import { describe, expect, test } from "bun:test"
import { zeroAddress } from "viem"
import { buildApp } from "../../src/runtimes/onedo/apps.js"
import { apiOrigin, publication } from "../../src/runtimes/onedo/publish.js"
import { oneDoTools } from "../../src/runtimes/onedo/tools.js"

const wallet = "0x1111111111111111111111111111111111111111"
const token = "0x2222222222222222222222222222222222222222"
const nft = "0x3333333333333333333333333333333333333333"
const end = { nonce: "0", expiry: "9999999999" }
const amount = { erc20: token, tokenAmount: "12" }
const item = { nft, tokenId: "0" }
describe("1Do publication", () => {
  test("DEX maps all three signing directions", () => {
    for (const primaryType of [
      "TokenForNativeOrder",
      "NativeForTokenOrder",
      "TokenForTokenOrder",
    ] as const) {
      const message =
        primaryType === "TokenForTokenOrder"
          ? { ...end, tokenIn: token, tokenOut: nft, amountIn: "12", amountOut: "1" }
          : { ...end, ...amount, nativeAmount: "1" }
      const signed = buildApp({ wallet, primaryType, message })
      const result = publication(signed, "0x42")
      expect(result.path).toBe("/api/dex/orders")
      expect(result.body).toMatchObject({
        orderHash: signed.authorizationHash,
        maker: wallet,
        order: {
          ...end,
          tokenIn: primaryType === "NativeForTokenOrder" ? zeroAddress : token,
          tokenOut:
            primaryType === "NativeForTokenOrder"
              ? token
              : primaryType === "TokenForNativeOrder"
                ? zeroAddress
                : nft,
          amountIn: primaryType === "NativeForTokenOrder" ? "1" : "12",
        },
      })
    }
  })
  test("NFT mappings preserve the side and token ID 0", () => {
    for (const primaryType of [
      "NftForNativeOrder",
      "NativeForNftOrder",
      "TokenForNftOrder",
      "NftForTokenOrder",
      "NftForNftOrder",
    ] as const) {
      const message =
        primaryType === "NftForNftOrder"
          ? { ...end, giveNft: nft, giveTokenId: "0", wantNft: token, wantTokenId: "7" }
          : primaryType.includes("Native")
            ? { ...end, ...item, nativeAmount: "1" }
            : { ...end, ...item, ...amount }
      const result = publication(buildApp({ wallet, primaryType, message }), "0x42")
      expect(result.path).toBe("/api/nftmarket/orders")
      expect(result.body).toMatchObject({
        order: {
          ...end,
          [primaryType.startsWith("Nft") ? "give" : "want"]: {
            assetType: 1,
            token: nft,
            tokenId: "0",
            amount: "1",
          },
        },
      })
    }
  })
  test("Will uses the signed plan and wallet", () => {
    const plan = {
      expiresAt: "100",
      timeUnlock: "0",
      executorFeeBps: "0",
      triggerMode: "0",
      willVersion: "1",
      beneficiaries: [{ addr: wallet, weight: "1" }],
    }
    const signed = buildApp({ wallet, primaryType: "WillPlan", message: plan })
    expect(publication(signed, "0x42")).toMatchObject({
      path: "/api/will",
      body: { self: wallet, planHash: signed.authorizationHash, selfSig: "0x42", plan },
    })
  })
  test("claim tools cannot accept live proof or endpoint from the model", () => {
    const tools = oneDoTools()
      .tools.map((tool) => tool.definition)
      .filter((tool) => /^onedo_(gift|redpacket)_/.test(tool.name))
    expect(tools.length).toBe(6)
    for (const t of tools) {
      expect(t.inputSchema.additionalProperties).toBe(false)
      expect(t.inputSchema.properties).not.toHaveProperty("signature")
      expect(t.inputSchema.properties).not.toHaveProperty("origin")
    }
  })
  test("reject plaintext remote origins and credentials", () => {
    const old = process.env.ONEDO_API_ORIGIN
    try {
      for (const url of [
        "http://example.org",
        "https://x:y@example.org",
        "https://example.org/orders",
      ]) {
        process.env.ONEDO_API_ORIGIN = url
        expect(apiOrigin).toThrow()
      }
    } finally {
      if (old === undefined) delete process.env.ONEDO_API_ORIGIN
      else process.env.ONEDO_API_ORIGIN = old
    }
  })
})
