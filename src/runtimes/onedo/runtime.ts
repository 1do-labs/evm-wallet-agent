import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import {
  type Address,
  concatHex,
  encodeFunctionData,
  type Hex,
  hashTypedData,
  parseAbi,
  sliceHex,
  zeroAddress,
} from "viem"
import {
  algorithm,
  checkCode,
  type Snapshot,
  snapshot,
  verifyAccount,
} from "../../smart-accounts/verification.js"
import {
  accounts,
  apps,
  chainId,
  delegate,
  ordinary,
  registry,
  rpc,
  verifier,
  verifierCodeHash,
} from "./deployment.js"

const abi = parseAbi([
  "function postQuantumPublicKey() view returns (bytes32,bytes32,uint256)",
  "function postQuantumDigest(bytes32 hash) view returns (bytes32)",
  "function erc7913Signer() view returns (bytes)",
  "function verifier() view returns (address)",
  "function ecdsaSigner() view returns (address)",
  "function sessionPayVerifier() view returns (address)",
  "function delegatedAccount() view returns (address)",
  "function implementation() view returns (address)",
  "function isAppEnabled(address app) view returns (bool)",
  "function isAppAllowed(address app) view returns (bool)",
  "function tokenTransferNonce(address asset,address to) view returns (uint256)",
  "function tokenTransferWithSig(address asset,address to,uint256 value,uint256 deadline,bytes signature) returns (bool)",
])

function reject(reason: string): never {
  throw new McpError(ErrorCode.InvalidRequest, reason)
}

export function hegota() {
  return snapshot(chainId, rpc)
}

export async function policy(ctx: Snapshot, wallet: Address) {
  if (ctx.chainId !== chainId) reject("Hegota Devnet-0 required")
  const { client, blockNumber } = ctx
  const target = { address: wallet, blockNumber, abi }
  const delegated = wallet.toLowerCase() === delegate.wallet.toLowerCase()
  if (delegated) {
    const marker = await client.getCode({ address: wallet, blockNumber })
    if (marker?.toLowerCase() !== `0xef0100${delegate.implementation.slice(2).toLowerCase()}`) {
      reject("Unexpected delegation")
    }
    await checkCode(ctx, delegate.implementation, delegate.codeHash)
    const [bound, implementation] = await Promise.all([
      client.readContract({ ...target, functionName: "delegatedAccount" }),
      client.readContract({ ...target, functionName: "implementation" }),
    ])
    if (
      bound.toLowerCase() !== wallet.toLowerCase() ||
      implementation !== delegate.implementation
    ) {
      reject("Unexpected account binding")
    }
  } else {
    const hash = accounts[wallet.toLowerCase() as keyof typeof accounts]
    if (!hash) {
      const marker = await client.getCode({ address: wallet, blockNumber })
      if (marker?.toLowerCase() !== `0xef0100${ordinary.implementation.slice(2).toLowerCase()}`) {
        reject("Unsupported account or unknown 1Do delegation")
      }
      await checkCode(ctx, ordinary.implementation, ordinary.codeHash)
      if (
        (await client.readContract({ ...target, functionName: "sessionPayVerifier" })) !==
        zeroAddress
      ) {
        reject("Unexpected ordinary Session Pay verifier")
      }
      return {
        wallet,
        chainId,
        blockNumber,
        algorithm: "ECDSA" as const,
        runtimeEcdsa: true,
        delegated: true,
        eoaAuthorityRetained: true,
        paymentSupported: true,
        sessionVersion: 1,
      }
    }
    await checkCode(ctx, wallet, hash)
  }
  await checkCode(ctx, verifier, verifierCodeHash)
  const [[seed, root, keyEpoch], signer, actualVerifier, ecdsa, sessionVerifier] =
    await Promise.all([
      client.readContract({ ...target, functionName: "postQuantumPublicKey" }),
      client.readContract({ ...target, functionName: "erc7913Signer" }),
      client.readContract({ ...target, functionName: "verifier" }),
      client.readContract({ ...target, functionName: "ecdsaSigner" }),
      client.readContract({ ...target, functionName: "sessionPayVerifier" }),
    ])
  if (![seed, root].every((part) => /^0x[0-9a-f]{40}0{24}$/i.test(part) && !/^0x0+$/.test(part))) {
    reject("Malformed public key")
  }
  const publicKey = concatHex([sliceHex(seed, 0, 20), sliceHex(root, 0, 20)])
  if (
    ecdsa !== zeroAddress ||
    actualVerifier !== verifier ||
    sessionVerifier !== verifier ||
    signer.toLowerCase() !== concatHex([verifier, publicKey]).toLowerCase()
  ) {
    reject("Unexpected Runtime signature policy")
  }
  return {
    wallet,
    chainId,
    blockNumber,
    algorithm: algorithm as typeof algorithm,
    verifier,
    publicKey,
    keyEpoch,
    sessionVersion: 2,
    runtimeEcdsa: false,
    delegated,
    eoaAuthorityRetained: delegated,
    paymentSupported: !delegated,
  }
}

export async function appStatus(ctx: Snapshot, wallet: Address) {
  const account = await policy(ctx, wallet)
  const at = { abi, blockNumber: ctx.blockNumber }
  const access = await Promise.all(
    Object.entries(apps).map(async ([name, address]) => {
      const [enabled, allowed] = await Promise.all([
        ctx.client.readContract({
          ...at,
          address: wallet,
          functionName: "isAppEnabled",
          args: [address],
        }),
        ctx.client.readContract({
          ...at,
          address: registry,
          functionName: "isAppAllowed",
          args: [address],
        }),
      ])
      return { name, address, enabled, allowed }
    }),
  )
  return { account, registry, access }
}

export type Payment = {
  wallet: Address
  asset: Address
  to: Address
  value: string
  deadline: string
}

export function paymentTypedData(payment: Payment, nonce: bigint) {
  const { wallet, asset, to, value, deadline } = payment
  return {
    domain: { name: "ERC8112 Token Transfer", version: "1", chainId, verifyingContract: wallet },
    primaryType: "TokenTransferWithSig",
    types: {
      TokenTransferWithSig: [
        { name: "wallet", type: "address" },
        { name: "asset", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    message: { wallet, asset, to, value, nonce: nonce.toString(), deadline },
  } as const
}

export type Policy = Awaited<ReturnType<typeof policy>>

export async function authorization(ctx: Snapshot, account: Policy, authorizationHash: Hex) {
  const signingDigest =
    account.algorithm === "ECDSA"
      ? authorizationHash
      : await ctx.client.readContract({
          address: account.wallet,
          abi,
          blockNumber: ctx.blockNumber,
          functionName: "postQuantumDigest",
          args: [authorizationHash],
        })
  return { account, authorizationHash, signingDigest }
}

export function assertUnchanged(
  original: Awaited<ReturnType<typeof authorization>>,
  current: Awaited<ReturnType<typeof authorization>>,
) {
  if (
    current.account.algorithm !== original.account.algorithm ||
    current.authorizationHash !== original.authorizationHash ||
    current.signingDigest !== original.signingDigest ||
    current.account.publicKey !== original.account.publicKey ||
    current.account.keyEpoch !== original.account.keyEpoch
  )
    reject("Account policy or authorization changed")
}

export async function prepare(ctx: Snapshot, input: Payment) {
  const { wallet, asset, to, value, deadline } = input
  if (BigInt(deadline) <= ctx.timestamp || to === zeroAddress || BigInt(value) <= 0n) {
    reject("Payment requires a future expiry, a recipient and a positive value")
  }
  const account = await policy(ctx, wallet)
  if (!account.paymentSupported) reject("Wallet approval requires a direct post-quantum account")
  const target = { address: wallet, abi, blockNumber: ctx.blockNumber }
  const nonce = await ctx.client.readContract({
    ...target,
    functionName: "tokenTransferNonce",
    args: [asset, to],
  })
  const typedData = paymentTypedData(input, nonce)
  const authorizationHash = hashTypedData({
    ...typedData,
    message: { ...typedData.message, value: BigInt(value), nonce, deadline: BigInt(deadline) },
  })
  const request = { chainId, wallet, asset, to, value, nonce: nonce.toString(), deadline }
  return { ...(await authorization(ctx, account, authorizationHash)), typedData, request }
}

export type Prepared = Awaited<ReturnType<typeof prepare>>

export async function verifyPayment(ctx: Snapshot, original: Prepared, signature: Hex) {
  const current = await prepare(ctx, original.request)
  assertUnchanged(original, current)
  const { wallet, asset, to, value, deadline } = current.request
  if (!(await verifyAccount(ctx, wallet, current.authorizationHash, signature))) return false
  return {
    to: wallet,
    data: encodeFunctionData({
      abi,
      functionName: "tokenTransferWithSig",
      args: [asset, to, BigInt(value), BigInt(deadline), signature],
    }),
  }
}
