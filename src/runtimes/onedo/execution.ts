import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import { type Address, encodeFunctionData, type Hex, parseAbi, toHex, zeroAddress } from "viem"
import type { prepareApp } from "./apps.js"
import { apps } from "./deployment.js"

const abi = parseAbi([
  "function executeRuntimeApp(address app,bytes data) payable returns (bytes)",
  "function fillSignedTokenForNativeOrderAsBuyer((address erc20,uint256 nativeAmount,uint256 tokenAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature) payable",
  "function fillSignedNftForNativeOrderAsBuyer((address nft,uint256 tokenId,uint256 nativeAmount,uint256 expiry,uint256 nonce) order,bytes makerSignature) payable",
  "function executeWill((uint256 expiresAt,uint256 timeUnlock,uint256 executorFeeBps,uint8 triggerMode,uint256 willVersion,(address addr,uint256 weight)[] beneficiaries) plan,bytes selfSig,address[] tokens)",
])
type PreparedApp = Awaited<ReturnType<typeof prepareApp>>
export function runtimeCall(wallet: Address, app: Address, data: Hex, value = 0n) {
  return {
    to: wallet,
    data: encodeFunctionData({ abi, functionName: "executeRuntimeApp", args: [app, data] }),
    value: toHex(value),
    result: "bytes" as const,
  }
}

// Settlement is opt-in and always requires another wallet confirmation. Only native
// purchases are supported here. A token pull requires a separate buyer authorization.
export function settlement(prepared: PreparedApp, proof: Hex, tokens?: Address[]) {
  const {
    typedData: { primaryType, message: m },
    account: { wallet },
    app,
  } = prepared
  const uint = (name: string) => BigInt(String(m[name]))
  if (primaryType === "WillPlan") {
    if (!tokens?.length || new Set(tokens).size !== tokens.length || tokens.includes(zeroAddress))
      throw new McpError(ErrorCode.InvalidParams, "Supply distinct ERC-20 assets to execute a Will")
    const plan = {
      expiresAt: uint("expiresAt"),
      timeUnlock: uint("timeUnlock"),
      executorFeeBps: uint("executorFeeBps"),
      triggerMode: Number(m.triggerMode),
      willVersion: uint("willVersion"),
      beneficiaries: (m.beneficiaries as { addr: Address; weight: string }[]).map(
        ({ addr, weight }) => ({ addr, weight: BigInt(weight) }),
      ),
    }
    return runtimeCall(
      wallet,
      apps.will,
      encodeFunctionData({ abi, functionName: "executeWill", args: [plan, proof, tokens] }),
    )
  }
  if (tokens || (primaryType !== "TokenForNativeOrder" && primaryType !== "NftForNativeOrder"))
    throw new McpError(ErrorCode.InvalidParams, "Select a native purchase or Will execution")
  const base = { nativeAmount: uint("nativeAmount"), expiry: uint("expiry"), nonce: uint("nonce") }
  const data =
    primaryType === "TokenForNativeOrder"
      ? encodeFunctionData({
          abi,
          functionName: "fillSignedTokenForNativeOrderAsBuyer",
          args: [{ ...base, erc20: m.erc20 as Address, tokenAmount: uint("tokenAmount") }, proof],
        })
      : encodeFunctionData({
          abi,
          functionName: "fillSignedNftForNativeOrderAsBuyer",
          args: [{ ...base, nft: m.nft as Address, tokenId: uint("tokenId") }, proof],
        })
  return runtimeCall(wallet, apps[app], data, base.nativeAmount)
}
