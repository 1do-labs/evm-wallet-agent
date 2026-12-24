import { expect, it } from "bun:test"
import { decodeFunctionData, parseAbi } from "viem"
import { delegate } from "../../src/runtimes/onedo/deployment.js"
import { appStatus, hegota, prepare, verifyPayment } from "../../src/runtimes/onedo/runtime.js"

// Historical, public, already spent authorization. Requires an archive-capable Devnet-0 RPC.
it.skipIf(process.env.HEGOTA_READ_ONLY !== "1")(
  "reconstructs ERC-8112 and checks all three Runtime policies without broadcasting",
  async () => {
    const ctx = await hegota()
    const tx = await ctx.client.getTransaction({
      hash: "0x7abfbaa2d0321fbd7190d610530822c655cf2e187dc16c68c8f9ff8a8e07764d",
    })
    if (!tx.to || !tx.blockNumber) throw new Error("Missing public test payment")
    const abi = parseAbi([
      "function tokenTransferWithSig(address asset,address to,uint256 value,uint256 deadline,bytes signature) returns (bool)",
    ])
    const {
      args: [asset, to, value, deadline, signature],
    } = decodeFunctionData({ abi, data: tx.input })
    const input = { wallet: tx.to, asset, to, value: String(value), deadline: String(deadline) }
    const blockNumber = tx.blockNumber - 1n
    const past = {
      ...ctx,
      blockNumber,
      timestamp: (await ctx.client.getBlock({ blockNumber })).timestamp,
    }
    const prepared = await prepare(past, input)
    const verified = await verifyPayment(past, prepared, signature)
    expect(Boolean(verified && verified.data === tx.input)).toBe(true)
    expect(
      await verifyPayment(
        past,
        await prepare(past, { ...input, value: String(value + 1n) }),
        signature,
      ),
    ).toBe(false)
    await expect(verifyPayment(ctx, prepared, signature)).rejects.toThrow()
    const ordinary = await appStatus(ctx, "0xf59E90362D5910e0C24Fd07f4A95b64f7fA7b409")
    expect(ordinary.account.sessionVersion).toBe(1)
    expect(ordinary.account.runtimeEcdsa).toBe(true)
    const delegated = await appStatus(ctx, delegate.wallet)
    expect(delegated.account.runtimeEcdsa).toBe(false)
    expect(delegated.account.eoaAuthorityRetained).toBe(true)
    expect(delegated.account.paymentSupported).toBe(false)
    expect(prepared.account.sessionVersion).toBe(2)
  },
  120000,
)

it.skipIf(process.env.HEGOTA_READ_ONLY !== "1")(
  "checks the Devnet-0 payment, DEX, NFT, Will, flash loan and reset receipts without signing",
  async () => {
    const { client } = await hegota()
    const primary = "0xd388fe218760f1a3a53ba2db7cf15ce3ffdaf40b"
    const borrower = "0x2724d5d09bbc2858ac732f55a748da85d713a0c8"
    for (const [hash, wallet, event] of [
      ["0x7abfbaa2d0321fbd7190d610530822c655cf2e187dc16c68c8f9ff8a8e07764d", primary, "0xddf252ad"],
      ["0xaf729ebed2fc17ba8c904be18fe44a1e3d8c56b7e5471dc9dfb1c0e1f488e642", primary, "0x43954e59"],
      ["0x5ef423059d848856f14fab9a1340ac6cda2e082e56bb8ec8d20e8065e14f4146", primary, "0xc1ead36a"],
      ["0xf189d5ebd3c0bedcd026141afb328566c781680c750b3bc13910a23a4f944756", primary, "0x036186ee"],
      [
        "0x189b2d16d8059d07dcb3bd7146750bc064d029ca17f358610fa97d0fe54f8897",
        borrower,
        "0x60a72e6f",
      ],
      ["0x0f08b02e53e771c0f4dd7c0b2e5261338f4a5a1eb4381bab794c0cb0b3a69aa4", primary, "0xec212cf8"],
    ] as const) {
      const receipt = await client.getTransactionReceipt({ hash })
      expect(receipt.status).toBe("success")
      expect(receipt.to?.toLowerCase()).toBe(wallet)
      expect(receipt.logs.some((log) => log.topics[0]?.startsWith(event))).toBe(true)
    }
  },
  120000,
)
