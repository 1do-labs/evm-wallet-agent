import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import {
  decodeFunctionData,
  encodeFunctionData,
  type Hex,
  hashTypedData,
  keccak256,
  parseAbi,
} from "viem"
import { z } from "zod"
import type { BrowserApproval } from "../../smart-accounts/approval.js"
import { address, bytes } from "../../smart-accounts/tools.js"
import { proofBytes, verifyAccount } from "../../smart-accounts/verification.js"
import { appArgs, buildApp, positive, requireAccess } from "./apps.js"
import { apps, chainId } from "./deployment.js"
import { runtimeCall } from "./execution.js"
import { apiOrigin, post } from "./publish.js"
import { assertUnchanged, authorization, hegota } from "./runtime.js"

const abi = parseAbi([
  "function resetWill()",
  "function executeWithSigNonce() view returns (uint256)",
  "function executeWithSig((address target,uint256 value,bytes data) call,uint256 deadline,bytes signature) payable returns(bytes)",
])
export const manageArgs = {
  wallet: address,
  deadline: positive,
  action: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("resetWill") }),
    z.strictObject({
      kind: z.literal("cancelOrder"),
      primaryType: appArgs.primaryType,
      message: appArgs.message,
    }),
  ]),
}
const manageSchema = z.strictObject(manageArgs)
type Input = z.output<typeof manageSchema>
function invalid(): never {
  throw new McpError(
    ErrorCode.InvalidRequest,
    "Invalid Runtime management request or signing authority",
  )
}

export function managementCall({ wallet, action }: Input) {
  if (action.kind === "resetWill")
    return { id: "will" as const, data: encodeFunctionData({ abi, functionName: "resetWill" }) }
  const { app, typedData } = buildApp({ wallet, ...action })
  if (app === "will") return invalid()
  const fields = typedData.types[action.primaryType]
  if (!fields) return invalid()
  const cancel = [
    {
      name: `cancelSigned${action.primaryType}`,
      type: "function",
      stateMutability: "nonpayable",
      inputs: [{ type: "tuple", name: "order", components: fields }],
      outputs: [],
    },
  ] as const
  return { id: app, data: encodeFunctionData({ abi: cancel, args: [typedData.message] }) }
}

export function managementTypedData(
  wallet: Input["wallet"],
  deadline: string,
  nonce: bigint,
  call: { to: Input["wallet"]; data: Hex },
) {
  return {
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
    message: {
      wallet,
      target: wallet,
      value: 0n,
      dataHash: keccak256(call.data),
      nonce,
      deadline: BigInt(deadline),
    },
    // Display metadata is outside the signed EIP-712 fields. The wallet verifies
    // its target, value and calldata preimage before displaying business intent.
    clearSigningContext: { call: { target: wallet, value: "0", data: call.data } },
  } as const
}

async function prepareAction(input: Input) {
  const { wallet, deadline } = input
  const { id, data } = managementCall(input)
  const ctx = await hegota()
  const account = await requireAccess(ctx, wallet, id)
  if (!account.paymentSupported || BigInt(deadline) <= ctx.timestamp) return invalid()
  const nonce = await ctx.client.readContract({
    abi,
    address: wallet,
    blockNumber: ctx.blockNumber,
    functionName: "executeWithSigNonce",
  })
  const app = apps[id]
  const call = runtimeCall(wallet, app, data)
  const typedData = managementTypedData(wallet, deadline, nonce, call)
  const hash = hashTypedData(typedData)
  return {
    typedData,
    ctx,
    call,
    request: { kind: "manage-app", chainId, wallet, app, data, deadline },
    prepared: await authorization(ctx, account, hash),
  }
}

export async function manage(approval: BrowserApproval, input: Input) {
  const { request, prepared, typedData } = await prepareAction(input)
  const { wallet, deadline } = input
  const link = await approval.open(
    {
      wallet,
      chainId,
      deadline,
      method: prepared.account.runtimeEcdsa ? "eth_signTypedData_v4" : "onedo_signApp",
      params: prepared.account.runtimeEcdsa
        ? [
            wallet,
            JSON.stringify(
              {
                ...typedData,
                types: {
                  ...typedData.types,
                  EIP712Domain: [
                    { name: "name", type: "string" },
                    { name: "version", type: "string" },
                    { name: "chainId", type: "uint256" },
                    { name: "verifyingContract", type: "address" },
                  ],
                },
              },
              (_, v) => (typeof v === "bigint" ? v.toString() : v),
            ),
          ]
        : [request],
      requireSelectedAccount: prepared.account.runtimeEcdsa,
      execution: { operation: input.action.kind },
      transactionProof: !prepared.account.runtimeEcdsa,
    },
    prepared.account.runtimeEcdsa ? 65 : proofBytes + 1024,
    async (proofInput) => {
      const data = prepared.account.runtimeEcdsa
        ? encodeFunctionData({
            abi,
            functionName: "executeWithSig",
            args: [
              { target: wallet, value: 0n, data: (await prepareAction(input)).call.data },
              BigInt(deadline),
              proofInput,
            ],
          })
        : proofInput
      const { ctx, prepared: current, call } = await prepareAction(input)
      assertUnchanged(prepared, current)
      const decoded = decodeFunctionData({ abi, data })
      if (decoded.functionName !== "executeWithSig") return false
      const [signed, expiry, proof] = decoded.args
      if (
        signed.target !== wallet ||
        signed.value !== 0n ||
        signed.data !== call.data ||
        expiry !== BigInt(deadline) ||
        !bytes(prepared.account.runtimeEcdsa ? 65 : proofBytes).safeParse(proof).success ||
        encodeFunctionData({ abi, functionName: "executeWithSig", args: decoded.args }) !== data
      )
        return false
      if (!(await verifyAccount(ctx, wallet, current.authorizationHash, proof as Hex))) return false
      return { to: wallet, data, result: "wrapped" }
    },
    input.action.kind === "cancelOrder"
      ? async (txHash) => {
          const built = buildApp({
            wallet,
            primaryType:
              input.action.kind === "cancelOrder"
                ? input.action.primaryType
                : "TokenForNativeOrder",
            message: input.action.kind === "cancelOrder" ? input.action.message : {},
          })
          await post(
            apiOrigin(),
            `/api/${built.app === "dex" ? "dex" : "nftmarket"}/orders`,
            { orderHash: built.authorizationHash, txHash, status: "cancelled" },
            "PATCH",
          )
        }
      : async (txHash) => {
          await post(apiOrigin(), "/api/will/invalidation", { wallet, chainId, txHash })
        },
  )
  return { ...prepared, ...link }
}
