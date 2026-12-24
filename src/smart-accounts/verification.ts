import {
  type Address,
  createPublicClient,
  encodeFunctionData,
  type Hex,
  http,
  keccak256,
  padHex,
  parseAbi,
  toFunctionSelector,
} from "viem"
import { getAllChains } from "../chains.js"

export const algorithm = "leanSPHINCS:160-v1"
export const proofBytes = 6772
const abi = parseAbi([
  "function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)",
  "function verify(bytes key, bytes32 hash, bytes signature) view returns (bytes4)",
  "function verifyMessage(bytes key, bytes message, bytes signature) view returns (bool)",
])

export async function snapshot(chainId: number, defaultUrl?: string) {
  const url =
    process.env[`EVM_RPC_URL_${chainId}`] ||
    defaultUrl ||
    getAllChains().find((chain) => chain.id === chainId)?.rpcUrls.default.http[0]
  if (!url) throw new Error("Configure an RPC for this chain first")
  const client = createPublicClient({ transport: http(url, { retryCount: 0, timeout: 15000 }) })
  if ((await client.getChainId()) !== chainId) throw new Error("RPC chain mismatch")
  const block = await client.getBlock()
  if (block.number === null) throw new Error("Missing block number")
  return { client, chainId, blockNumber: block.number, timestamp: block.timestamp }
}
export type Snapshot = Awaited<ReturnType<typeof snapshot>>

export async function checkCode(ctx: Snapshot, address: Address, hash: Hex) {
  const code = await ctx.client.getCode({ address, blockNumber: ctx.blockNumber })
  if (!code || code === "0x" || keccak256(code) !== hash.toLowerCase()) {
    throw new Error("Contract code does not match its deployment")
  }
}

export async function verifyAccount(ctx: Snapshot, account: Address, hash: Hex, signature: Hex) {
  const data = encodeFunctionData({
    abi,
    functionName: "isValidSignature",
    args: [hash, signature],
  })
  const result = await ctx.client.call({ to: account, data, blockNumber: ctx.blockNumber })
  return result.data?.toLowerCase() === padHex("0x1626ba7e", { size: 32, dir: "right" })
}

export async function verifyLean(
  ctx: Snapshot,
  input: {
    verifier: Address
    verifierCodeHash: Hex
    publicKey: Hex
    signature: Hex
    message: Hex
    kind: "application" | "frame"
  },
) {
  const { verifier, verifierCodeHash, publicKey, signature, message, kind } = input
  await checkCode(ctx, verifier, verifierCodeHash)
  const data = encodeFunctionData({
    abi,
    functionName: kind === "application" ? "verify" : "verifyMessage",
    args: [publicKey, message, signature],
  })
  const result = await ctx.client.call({ to: verifier, data, blockNumber: ctx.blockNumber })
  const expected =
    kind === "application"
      ? padHex(toFunctionSelector("verify(bytes,bytes32,bytes)"), { size: 32, dir: "right" })
      : padHex("0x01", { size: 32 })
  return result.data?.toLowerCase() === expected
}
