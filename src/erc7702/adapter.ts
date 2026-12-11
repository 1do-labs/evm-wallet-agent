import type { Address, Chain, Hex, PublicClient, WalletClient } from "viem"
import { createPublicClient, createWalletClient, http } from "viem"
import { privateKeyToAccount, signAuthorization } from "viem/accounts"
import { getContainer } from "../container.js"

export interface Erc7702WalletAdapter {
  getAddress(): Address
  getChain(): Chain
  getPublicClient(): PublicClient
  getWalletClient(): WalletClient & { account: NonNullable<WalletClient["account"]> }
  signAuthorization(input: { implementation: Address; chainId: number; nonce: number }): Promise<{
    address: Address
    chainId: number
    nonce: number
    yParity: number
    r: Hex
    s: Hex
  }>
}

export function createLocalErc7702WalletAdapter(): Erc7702WalletAdapter {
  const container = getContainer()
  const connected = container.walletEffects.getCurrentAccount()
  if (!connected.isConnected || !connected.address) throw new Error("No wallet connected")
  const address = connected.address
  const chain = container.chainAdapter.getChain(container.walletEffects.getChainId())
  if (!chain) throw new Error(`Chain ${container.walletEffects.getChainId()} is not supported`)
  const privateKey = container.privateKeyWallets.get(address)
  if (!privateKey) throw new Error("ERC-7702 signing requires the private-key wallet mode")

  const account = privateKeyToAccount(privateKey)
  if (account.address.toLowerCase() !== address.toLowerCase()) {
    throw new Error("Imported private key does not match the connected wallet")
  }
  const rpcUrl = process.env[`EVM_RPC_URL_${chain.id}`] || chain.rpcUrls.default.http[0]
  const transport = http(rpcUrl)
  const publicClient = createPublicClient({ chain, transport })
  const walletClient = createWalletClient({ account, chain, transport }) as WalletClient & {
    account: NonNullable<WalletClient["account"]>
  }

  return {
    getAddress: () => address,
    getChain: () => chain,
    getPublicClient: () => publicClient,
    getWalletClient: () => walletClient,
    signAuthorization: async ({ implementation, chainId, nonce }) => {
      const signed = await signAuthorization({
        privateKey,
        contractAddress: implementation,
        chainId,
        nonce,
      })
      if (typeof signed.yParity !== "number")
        throw new Error("Signer did not return an ERC-7702 yParity")
      return {
        address: signed.address,
        chainId: signed.chainId,
        nonce: signed.nonce,
        yParity: signed.yParity,
        r: signed.r,
        s: signed.s,
      }
    },
  }
}
