import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import {
  type Address,
  concatHex,
  getAddress,
  type Hex,
  hashStruct,
  hashTypedData,
  keccak256,
  sliceHex,
  zeroAddress,
} from "viem"
import { z } from "zod"
import { address, bytes } from "../../smart-accounts/tools.js"
import type { Snapshot } from "../../smart-accounts/verification.js"
import { positive, requireAccess, sessionState } from "./apps.js"
import { chainId } from "./deployment.js"
import { authorization, type Policy } from "./runtime.js"

const terms = {
  wallet: address,
  payee: address.refine((a) => a !== zeroAddress),
  token: address,
  spendLimit: positive,
  sessionExpiresAt: positive,
}
export const grantArgs = {
  ...terms,
  key: z.union([
    z.strictObject({ sessionKey: address.refine((a) => a !== zeroAddress), salt: bytes(32) }),
    z.strictObject({ publicKey: bytes(40), nonce: bytes(32) }),
  ]),
}
const grantSchema = z.strictObject(grantArgs)
type GrantInput = z.output<typeof grantSchema>

function reject(reason: string): never {
  throw new McpError(ErrorCode.InvalidRequest, reason)
}

export function grantData(account: Policy, input: GrantInput) {
  const { key, payee, token, spendLimit, sessionExpiresAt } = input
  const ordinaryKey = "sessionKey" in key
  if (account.runtimeEcdsa !== ordinaryKey) reject("Session key does not match Runtime policy")
  if (
    "publicKey" in key &&
    (key.publicKey.toLowerCase() === account.publicKey?.toLowerCase() ||
      /^0x0{40}|0{40}$/.test(key.publicKey))
  )
    reject("Expected an independent session public key")
  const binding =
    "sessionKey" in key
      ? key
      : {
          sessionKey: getAddress(sliceHex(keccak256(key.publicKey), 12)),
          salt: keccak256(concatHex([key.publicKey, key.nonce])),
        }
  const message = { ...binding, payee, token, spendLimit, sessionExpiresAt }
  const types = {
    SessionGrant: [
      { name: "sessionKey", type: "address" },
      { name: "payee", type: "address" },
      { name: "token", type: "address" },
      { name: "spendLimit", type: "uint256" },
      { name: "sessionExpiresAt", type: "uint256" },
      { name: "salt", type: "bytes32" },
    ],
  }
  const primaryType = "SessionGrant"
  const typedData = { domain: domain(account), types, primaryType, message } as const
  return {
    typedData,
    sessionId: hashStruct({ types, primaryType, data: message }),
    hash: hashTypedData(typedData),
  }
}

function domain(account: Policy) {
  return {
    name: "Session Pay on 1Do",
    version: String(account.sessionVersion),
    chainId,
    verifyingContract: account.wallet,
  }
}

export async function prepareGrant(ctx: Snapshot, input: GrantInput) {
  const account = await requireAccess(ctx, input.wallet, "sessionPay")
  if (BigInt(input.sessionExpiresAt) <= ctx.timestamp) reject("Expired session")
  const { typedData, sessionId, hash } = grantData(account, input)
  return { ...(await authorization(ctx, account, hash)), typedData, sessionId }
}

export function settlementData(account: Policy, sessionId: Hex, newTotalPaid: string) {
  const epoch = account.keyEpoch ?? 0n
  const fields = [
    { name: "sessionId", type: "bytes32" },
    { name: "newTotalPaid", type: "uint256" },
  ]
  if (epoch > 0n) fields.push({ name: "keyEpoch", type: "uint256" })
  const message = { sessionId, newTotalPaid, ...(epoch > 0n ? { keyEpoch: epoch.toString() } : {}) }
  const typedData = {
    domain: domain(account),
    primaryType: "SettlementAuthorization" as const,
    types: { SettlementAuthorization: fields },
    message,
  }
  // Session keys sign this digest directly. Never wrap it in the owner's domain.
  return { typedData, signingDigest: hashTypedData(typedData) }
}

export async function prepareSettlement(
  ctx: Snapshot,
  wallet: Address,
  sessionId: Hex,
  newTotalPaid: string,
) {
  const state = await sessionState(ctx, wallet, sessionId)
  if (state.revoked || BigInt(newTotalPaid) <= state.totalPaid)
    reject("Session revoked or cumulative amount not increasing")
  return {
    ...state,
    ...settlementData(state.account, sessionId, newTotalPaid),
    grantVerified: false,
  }
}
