import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import { type Address, encodeFunctionData, hashTypedData, keccak256, parseAbi } from "viem"
import { checkCode, type Snapshot } from "../../smart-accounts/verification.js"
import { appCode, apps, chainId } from "./deployment.js"
import { runtimeCall } from "./execution.js"
import { appStatus, authorization } from "./runtime.js"

// This borrower only accepts a callback from its owner with the same initiator.
// Keep this Devnet test path separate from arbitrary borrower / calldata execution.
const borrower = "0x07DbAB5a4a3339Bb87C61F32726EDEF92d2e937e"
const borrowerHash = "0x4d26a3a11ede1b389ab57c6a5d1338fc5e6629ed1518019a390177eb0b415b78"
const token = "0x612Ec0b5Dda84e5E9Ef90E05029B892e3439CF6b"
const tokenHash = "0x45b922c7456587cc5930c142d581afbf44d75daf5de2512bd62b9a6ee73ad425"
const abi = parseAbi([
  "function executeBatch((address target,uint256 value,bytes data)[] calls)",
  "function enableApp(address app)",
  "function disableApp(address app)",
  "function balanceOf(address owner) view returns (uint256)",
  "function owner() view returns (address)",
  "function flashLoan(address receiver,address token,uint256 amount,bytes data) returns (bool)",
  "function flashFee(address token,uint256 amount) view returns (uint256)",
  "function executeWithSigNonce() view returns (uint256)",
])

export async function flashTest(ctx: Snapshot, wallet: Address) {
  const { account, access } = await appStatus(ctx, wallet)
  const app = access.find((row) => row.address === apps.flashLoan)
  if (!app?.allowed) throw new McpError(ErrorCode.InvalidRequest, "Flash Loan is not allowed")
  await Promise.all([
    checkCode(ctx, borrower, borrowerHash),
    checkCode(ctx, token, tokenHash),
    checkCode(ctx, apps.flashLoan, appCode.flashLoan),
  ])
  const at = { abi, blockNumber: ctx.blockNumber }
  const amount = 1n
  const [owner, liquidity, fee, nonce] = await Promise.all([
    ctx.client.readContract({ ...at, address: borrower, functionName: "owner" }),
    ctx.client.readContract({ ...at, address: token, functionName: "balanceOf", args: [wallet] }),
    ctx.client.readContract({
      ...at,
      address: apps.flashLoan,
      functionName: "flashFee",
      args: [token, amount],
    }),
    ctx.client.readContract({ ...at, address: wallet, functionName: "executeWithSigNonce" }),
  ])
  if (wallet !== owner || liquidity < amount || fee !== 0n)
    throw new McpError(ErrorCode.InvalidRequest, "Test borrower, liquidity or fee mismatch")
  const loan = encodeFunctionData({
    abi,
    functionName: "flashLoan",
    args: [borrower, token, amount, "0x"],
  })
  const call = { target: wallet, value: 0n, data: runtimeCall(wallet, apps.flashLoan, loan).data }
  const permission = (enabled: boolean) => ({
    target: wallet,
    value: 0n,
    data: encodeFunctionData({
      abi,
      functionName: enabled ? "enableApp" : "disableApp",
      args: [apps.flashLoan],
    }),
  })
  const data = encodeFunctionData({
    abi,
    functionName: "executeBatch",
    args: [app.enabled ? [call] : [permission(true), call, permission(false)]],
  })
  const deadline = ctx.timestamp + 600n
  const hash = hashTypedData({
    domain: { name: "1do ExecuteWithSig", version: "1", chainId, verifyingContract: wallet },
    types: {
      ExecuteWithSig: [
        { name: "wallet", type: "address" },
        { name: "target", type: "address" },
        { name: "value", type: "uint256" },
        { name: "dataHash", type: "bytes32" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "ExecuteWithSig",
    message: { wallet, target: wallet, value: 0n, dataHash: keccak256(data), nonce, deadline },
  })
  return {
    ...(await authorization(ctx, account, hash)),
    borrower,
    token,
    amount,
    fee,
    liquidity,
    temporarilyEnable: !app.enabled,
    execution: {
      wallet,
      target: wallet,
      value: 0n,
      data,
      nonce,
      deadline,
      chainId,
      keyEpoch: account.keyEpoch ?? 0n,
    },
  }
}
