import type { Address, Hex } from "viem"
import { createLocalErc7702WalletAdapter, type Erc7702WalletAdapter } from "./adapter.js"

const delegationPrefix = "0xef0100"
const writeLocks = new Map<string, Promise<unknown>>()

export type SignedErc7702Authorization = {
  address: Address
  chainId: number
  nonce: number
  yParity: number
  r: Hex
  s: Hex
}

function adapter(): Erc7702WalletAdapter {
  return createLocalErc7702WalletAdapter()
}

function context() {
  const wallet = adapter()
  return {
    wallet,
    address: wallet.getAddress(),
    chain: wallet.getChain(),
    chainId: wallet.getChain().id,
  }
}

async function withWriteLock<T>(
  address: Address,
  chainId: number,
  operation: () => Promise<T>,
): Promise<T> {
  const key = `${chainId}:${address.toLowerCase()}`
  const previous = writeLocks.get(key) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(operation)
  writeLocks.set(key, current)
  try {
    return await current
  } finally {
    if (writeLocks.get(key) === current) writeLocks.delete(key)
  }
}

export function parseErc7702DelegationTarget(code: unknown): Address | undefined {
  if (typeof code !== "string" || !new RegExp(`^${delegationPrefix}[0-9a-f]{40}$`, "iu").test(code))
    return undefined
  return `0x${code.slice(delegationPrefix.length)}` as Address
}

export async function getErc7702Status(expectedImplementation?: Address) {
  const { wallet, address, chain, chainId } = context()
  const client = wallet.getPublicClient()
  const code = await client.getCode({ address })
  const delegationTarget = parseErc7702DelegationTarget(code)
  const implementationDeployed = expectedImplementation
    ? (await client.getCode({ address: expectedImplementation })) !== "0x"
    : undefined
  return {
    address,
    chainId,
    chain: chain.name,
    code,
    delegationTarget,
    delegated: Boolean(delegationTarget),
    matchesExpectedImplementation: expectedImplementation
      ? delegationTarget?.toLowerCase() === expectedImplementation.toLowerCase()
      : undefined,
    implementationDeployed,
  }
}

export async function prepareErc7702Authorization(implementation: Address, nonce?: number) {
  const { wallet, address, chainId } = context()
  const resolvedNonce =
    nonce ?? (await wallet.getPublicClient().getTransactionCount({ address, blockTag: "pending" }))
  return {
    authorization: { chainId, address: implementation, nonce: resolvedNonce },
    transaction: {
      type: "eip7702" as const,
      chainId,
      value: 0n,
      authorizationList: [{ chainId, address: implementation, nonce: resolvedNonce }],
    },
  }
}

export async function signErc7702Authorization(
  implementation: Address,
  nonce?: number,
): Promise<SignedErc7702Authorization> {
  const prepared = await prepareErc7702Authorization(implementation, nonce)
  return adapter().signAuthorization({
    implementation: prepared.authorization.address,
    chainId: prepared.authorization.chainId,
    nonce: prepared.authorization.nonce,
  })
}

export async function activateErc7702Account(implementation: Address) {
  const { wallet, address, chainId } = context()
  return withWriteLock(address, chainId, async () => {
    const prepared = await prepareErc7702Authorization(implementation)
    const signedAuthorization = await adapter().signAuthorization({
      implementation: prepared.authorization.address,
      chainId: prepared.authorization.chainId,
      nonce: prepared.authorization.nonce,
    })
    const hash = await wallet.getWalletClient().sendTransaction({
      account: wallet.getWalletClient().account,
      type: "eip7702",
      chain: wallet.getChain(),
      value: 0n,
      authorizationList: [signedAuthorization],
    })
    return { hash, signedAuthorization, prepared, status: "submitted" as const }
  })
}

export async function waitForErc7702Transaction(hash: Hex, confirmations = 1) {
  const receipt = await adapter()
    .getPublicClient()
    .waitForTransactionReceipt({ hash, confirmations })
  return {
    hash,
    status: receipt.status,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed,
    transactionIndex: receipt.transactionIndex,
  }
}

export async function simulateErc7702Transaction(input: {
  to: Address
  data?: Hex
  value?: bigint
}) {
  const wallet = adapter()
  const result = await wallet
    .getPublicClient()
    .call({ account: wallet.getAddress(), to: input.to, data: input.data, value: input.value })
  return { ok: true as const, result: result.data ?? "0x" }
}
