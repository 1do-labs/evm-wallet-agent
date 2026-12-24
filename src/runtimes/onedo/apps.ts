import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import {
  type Address,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  hashTypedData,
  maxUint256,
  parseAbi,
  zeroAddress,
} from "viem"
import { z } from "zod"
import { address } from "../../smart-accounts/tools.js"
import { checkCode, type Snapshot } from "../../smart-accounts/verification.js"
import { appCode, apps, chainId, registry } from "./deployment.js"
import { authorization, policy } from "./runtime.js"

const amount = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,77})$/)
  .refine((n) => BigInt(n) <= maxUint256)
export const positive = amount.refine((n) => n !== "0")
const asset = address.refine((a) => a !== zeroAddress)
const end = { expiry: positive, nonce: amount }
const nativeDex = { erc20: asset, nativeAmount: positive, tokenAmount: positive, ...end }
const nftToken = { nft: asset, tokenId: amount, erc20: asset, tokenAmount: positive, ...end }
const nftNative = { nft: asset, tokenId: amount, nativeAmount: positive, ...end }
const beneficiary = z.strictObject({ addr: asset, weight: positive })
// Insertion order below is the EIP-712 field order. Types are never supplied by a model.
const messages = {
  TokenForTokenOrder: {
    tokenIn: asset,
    tokenOut: asset,
    amountIn: positive,
    amountOut: positive,
    ...end,
  },
  NativeForTokenOrder: nativeDex,
  TokenForNativeOrder: nativeDex,
  NftForTokenOrder: nftToken,
  TokenForNftOrder: nftToken,
  NftForNativeOrder: nftNative,
  NativeForNftOrder: nftNative,
  NftForNftOrder: {
    giveNft: asset,
    giveTokenId: amount,
    wantNft: asset,
    wantTokenId: amount,
    ...end,
  },
  WillPlan: {
    expiresAt: positive,
    timeUnlock: amount,
    executorFeeBps: amount.refine((n) => BigInt(n) <= 100n),
    triggerMode: z.enum(["0", "1"]),
    willVersion: positive,
    beneficiaries: z.array(beneficiary).min(1).max(128),
  },
}
const names = Object.keys(messages) as [keyof typeof messages, ...(keyof typeof messages)[]]
export const appArgs = {
  wallet: address,
  primaryType: z.enum(names),
  message: z.record(z.string(), z.union([z.string(), z.array(beneficiary)])),
}
const schema = z.strictObject(appArgs)
type AppInput = z.output<typeof schema>
const domains = {
  dex: "Dex Order on 1Do",
  nftMarket: "NFT Market Order on 1Do",
  will: "Will Plan on 1Do",
}
const abi = parseAbi([
  "function isAppAllowed(address app) view returns (bool)",
  "function isAppEnabled(address app) view returns (bool)",
  "function sessionState(bytes32 id) view returns (uint256,bool)",
  "function willState() view returns (uint256,bytes32)",
  "function maxFlashLoan(address token) view returns (uint256)",
  "function flashFee(address token,uint256 amount) view returns (uint256)",
  "function executeRuntimeApp(address app,bytes data) view returns (bytes)",
])

export function buildApp(input: AppInput) {
  const { wallet, primaryType } = input
  const shape = messages[primaryType]
  const parsed = z.strictObject(shape).safeParse(input.message)
  if (!parsed.success)
    throw new McpError(ErrorCode.InvalidParams, `Invalid fields for ${primaryType}`)
  const message: Record<string, unknown> = parsed.data
  if (primaryType === "TokenForTokenOrder" && message.tokenIn === message.tokenOut) {
    throw new McpError(ErrorCode.InvalidParams, "Order assets must differ")
  }
  const app =
    primaryType === "WillPlan" ? "will" : primaryType.includes("Nft") ? "nftMarket" : "dex"
  const types: Record<string, { name: string; type: string }[]> = {
    [primaryType]: Object.entries(shape).map(([name, validator]) => ({
      name,
      type:
        validator === asset
          ? "address"
          : name === "triggerMode"
            ? "uint8"
            : name === "beneficiaries"
              ? "Beneficiary[]"
              : "uint256",
    })),
  }
  if (app === "will")
    types.Beneficiary = [
      { name: "addr", type: "address" },
      { name: "weight", type: "uint256" },
    ]
  const domain = { name: domains[app], version: "1", chainId, verifyingContract: wallet }
  const typedData = { primaryType, types, domain, message }
  return {
    app,
    typedData,
    deadline: String(message.expiry ?? message.expiresAt),
    authorizationHash: hashTypedData(typedData),
  } as const
}

export async function requireAccess(ctx: Snapshot, wallet: Address, id: keyof typeof appCode) {
  const app = apps[id]
  const account = await policy(ctx, wallet)
  await checkCode(ctx, app, appCode[id])
  const at = { abi, blockNumber: ctx.blockNumber, args: [app] as const }
  const [allowed, enabled] = await Promise.all([
    ctx.client.readContract({ ...at, address: registry, functionName: "isAppAllowed" }),
    ctx.client.readContract({ ...at, address: wallet, functionName: "isAppEnabled" }),
  ])
  if (!allowed || !enabled)
    throw new McpError(ErrorCode.InvalidRequest, "App disabled or not allowed by Registry")
  return account
}

export async function prepareApp(ctx: Snapshot, input: AppInput) {
  const { app, typedData, deadline, authorizationHash } = buildApp(input)
  if (BigInt(deadline) <= ctx.timestamp)
    throw new McpError(ErrorCode.InvalidRequest, "Expired authorization")
  const account = await requireAccess(ctx, input.wallet, app)
  if (!account.paymentSupported)
    throw new McpError(ErrorCode.InvalidRequest, "Delegated PQ wallet approval unavailable")
  if (app === "will") {
    const data = await readApp(
      ctx,
      input.wallet,
      apps.will,
      encodeFunctionData({ abi, functionName: "willState" }),
    )
    const [version] = decodeFunctionResult({ abi, functionName: "willState", data })
    if (version.toString() !== typedData.message.willVersion)
      throw new McpError(ErrorCode.InvalidRequest, "Stale Will version")
  }
  return { ...(await authorization(ctx, account, authorizationHash)), app, typedData, deadline }
}

function readApp(ctx: Snapshot, wallet: Address, app: Address, call: Hex) {
  return ctx.client.readContract({
    address: wallet,
    abi,
    blockNumber: ctx.blockNumber,
    functionName: "executeRuntimeApp",
    args: [app, call],
  })
}
export async function sessionState(ctx: Snapshot, wallet: Address, sessionId: Hex) {
  const account = await requireAccess(ctx, wallet, "sessionPay")
  const data = await readApp(
    ctx,
    wallet,
    apps.sessionPay,
    encodeFunctionData({ abi, functionName: "sessionState", args: [sessionId] }),
  )
  const [totalPaid, revoked] = decodeFunctionResult({ abi, functionName: "sessionState", data })
  return { account, sessionId, totalPaid, revoked }
}

export async function quote(ctx: Snapshot, token: Address, amount: bigint) {
  await checkCode(ctx, apps.flashLoan, appCode.flashLoan)
  const target = { address: apps.flashLoan, blockNumber: ctx.blockNumber, abi }
  const [liquidity, fee] = await Promise.all([
    ctx.client.readContract({ ...target, functionName: "maxFlashLoan", args: [token] }),
    ctx.client.readContract({ ...target, functionName: "flashFee", args: [token, amount] }),
  ])
  return {
    chainId,
    blockNumber: ctx.blockNumber,
    lender: apps.flashLoan,
    token,
    amount,
    fee,
    repayment: amount + fee,
    liquidity,
    sufficient: amount <= liquidity,
  }
}
