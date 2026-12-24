import { type Address, hashTypedData, maxUint256, parseAbi, zeroAddress } from "viem"
import { z } from "zod"
import type { BrowserApproval } from "../../smart-accounts/approval.js"
import { address, defineTool } from "../../smart-accounts/tools.js"
import { proofBytes, verifyAccount } from "../../smart-accounts/verification.js"
import { browserRequest } from "./browser.js"
import { chainId } from "./deployment.js"
import { apiOrigin, post } from "./publish.js"
import { assertUnchanged, authorization, hegota, policy } from "./runtime.js"

const abi = parseAbi([
  "function tokenTransferNonce(address asset,address to) view returns (uint256)",
  "function nftTransferNonce(address asset,uint256 tokenId) view returns (uint256)",
])
const uint = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,77})$/)
  .refine((x) => BigInt(x) <= maxUint256)
const base = {
  wallet: address,
  asset: address,
  to: address,
  deadline: uint,
  note: z.string().max(280).optional(),
}
type Input = {
  wallet: Address
  asset: Address
  to: Address
  deadline: string
  note?: string
  nonce?: string
} & ({ value: string } | { tokenId: string })

export async function prepareClaim(ctx: Awaited<ReturnType<typeof hegota>>, input: Input) {
  const { wallet, asset, to, deadline } = input
  const nft = "tokenId" in input
  const amount = nft ? input.tokenId : input.value
  if (
    BigInt(deadline) <= ctx.timestamp ||
    BigInt(deadline) > 9223372036854775807n ||
    (nft ? asset === zeroAddress : BigInt(amount) === 0n)
  )
    throw Error("Invalid transfer or deadline")
  const account = await policy(ctx, wallet)
  if (!account.paymentSupported) throw Error("Unsupported delegated wallet")
  const at = { abi, address: wallet, blockNumber: ctx.blockNumber }
  const nonce = (
    nft
      ? await ctx.client.readContract({
          ...at,
          functionName: "nftTransferNonce",
          args: [asset, BigInt(amount)],
        })
      : await ctx.client.readContract({
          ...at,
          functionName: "tokenTransferNonce",
          args: [asset, to],
        })
  ).toString()
  if (input.nonce !== undefined && nonce !== input.nonce) throw Error("Nonce changed")
  const primaryType = nft ? "NFTTransferWithSig" : "TokenTransferWithSig"
  const field = nft ? "tokenId" : "value"
  const message = { wallet, asset, to, [field]: amount, nonce, deadline }
  const typedData = {
    domain: {
      name: nft ? "ERC8114 NFT Transfer" : "ERC8112 Token Transfer",
      version: "1",
      chainId,
      verifyingContract: wallet,
    },
    primaryType,
    types: {
      [primaryType]: ["wallet", "asset", "to", field, "nonce", "deadline"].map((name, i) => ({
        name,
        type: i < 3 ? "address" : "uint256",
      })),
    },
    message,
  }
  return {
    ...(await authorization(ctx, account, hashTypedData(typedData))),
    typedData,
    request: { chainId, ...message },
  }
}

export function claimTools(approval: BrowserApproval) {
  async function run(input: Input, action: string) {
    const prepared = await prepareClaim(await hegota(), input)
    if (action === "prepare") return prepared
    const purpose = "tokenId" in input ? "gift" : "redpacket"
    const origin = apiOrigin()
    const external =
      action === "create_link" ||
      (!prepared.account.runtimeEcdsa && (purpose === "gift" || input.to === zeroAddress))
    const request = external
      ? {
          chainId,
          wallet: input.wallet,
          deadline: input.deadline,
          external: true,
          method: "External wallet signature",
          params: [{ typedData: prepared.typedData, signingDigest: prepared.signingDigest }],
          requireSelectedAccount: false,
        }
      : browserRequest(prepared)
    const warning = input.to === zeroAddress ? "任何获得链接的人均可领取" : "仅指定地址可领取"
    const link = await approval.open(
      {
        ...request,
        storage: { origin, action: `服务端验证签名并加密存储，${warning}。备注不参与签名。` },
      },
      prepared.account.runtimeEcdsa ? 65 : proofBytes,
      async (proof) => {
        const ctx = await hegota()
        const current = await prepareClaim(ctx, input)
        assertUnchanged(prepared, current)
        if (!(await verifyAccount(ctx, input.wallet, current.authorizationHash, proof)))
          return false
        const result = await post(origin, "/api/signed-transfers", {
          ...current.request,
          purpose,
          note: input.note,
          signature: proof,
        })
        if (
          !result.id ||
          !result.key ||
          ![result.id, result.key].every((v) => /^[0-9a-f]{64}$/.test(v)) ||
          result.digest !== current.authorizationHash
        )
          return false
        return {
          stored: current.authorizationHash,
          link: `${origin}/${purpose}/claim?id=${result.id}#${result.key}`,
        }
      },
    )
    return { ...prepared, ...link, signing: external ? "external" : "browser", warning }
  }
  return ["prepare", "create", "create_link"].flatMap((action) => {
    const info =
      action === "prepare"
        ? "Prepare unsigned typed data."
        : (action === "create_link"
            ? "Verify an external wallet signature on the local page."
            : "Sign via browser, or import a signature locally for unsupported PQ requests.") +
          " Show the approval URL to the user. Never fetch it or ask for the signature or claim URL."
    const schema = action === "create_link" ? { ...base, nonce: uint } : base
    return [
      defineTool(
        `onedo_redpacket_${action}`,
        `ERC-8112 token or native claim. Zero recipient means bearer. ${info}`,
        { ...schema, value: uint },
        (args) => run(args, action),
      ),
      defineTool(
        `onedo_gift_${action}`,
        `ERC-8114 NFT claim. Zero recipient means bearer. ${info}`,
        { ...schema, tokenId: uint },
        (args) => run(args, action),
      ),
    ]
  })
}
