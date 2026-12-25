import { describe, expect, it } from "bun:test"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import {
  type Address,
  concatHex,
  decodeFunctionData,
  encodeAbiParameters,
  type Hex,
  hashTypedData,
  keccak256,
  parseAbi,
  zeroAddress,
} from "viem"
import { version } from "../../package.json"
import { buildApp, sessionState } from "../../src/runtimes/onedo/apps.js"
import { browserRequest } from "../../src/runtimes/onedo/browser.js"
import { chainId } from "../../src/runtimes/onedo/deployment.js"
import { assertUnchanged, policy, prepare } from "../../src/runtimes/onedo/runtime.js"
import { SignTypedDataArgsSchema } from "../../src/schemas.js"
import { createMcpServer } from "../../src/server.js"
import { smartAccountTools } from "../../src/smart-accounts/tools.js"
import { type Snapshot, verifyAccount, verifyLean } from "../../src/smart-accounts/verification.js"

const wallet: Address = "0xf59E90362D5910e0C24Fd07f4A95b64f7fA7b409"
const to: Address = "0x038714B6C1D6b449383cc6faE23Bf4F2eb7Ff262"
const pq: Address = "0xd388fE218760f1A3a53ba2db7cf15cE3ffDAF40B"
const payment = { wallet, asset: zeroAddress, to, value: "123", deadline: "2000000000" }
const digest = keccak256("0x1234")
const ctx = (client: unknown) =>
  ({ client, blockNumber: 5n, chainId, timestamp: 1000n }) as Snapshot

describe("single-server MCP", () => {
  it("keeps runtime tools isolated and refuses calls to disabled adapters", async () => {
    for (const enabled of ["", "1do", ""]) {
      const server = createMcpServer(enabled)
      const client = new Client({ name: "wallet-tests", version: "1" })
      const [a, b] = InMemoryTransport.createLinkedPair()
      await Promise.all([server.connect(a), client.connect(b)])
      try {
        expect(client.getServerVersion()?.version).toBe(version)
        const names = (await client.listTools()).tools.map((t) => t.name)
        expect(new Set(names).size).toBe(names.length)
        for (const name of ["erc7702_status", "verify_post_quantum_signature", "sign_typed_data"])
          expect(names).toContain(name)
        expect(names.includes("onedo_runtime_status")).toBe(Boolean(enabled))
        const call = client.callTool({ name: "onedo_approval_status", arguments: {} })
        if (enabled)
          expect((await call).content).toEqual([{ type: "text", text: '{"status":"idle"}' }])
        else await expect(call).rejects.toThrow("Unknown tool")
        if (enabled) {
          for (const args of [
            { ...payment, value: 12 },
            { ...payment, deadline: "0" },
            { ...payment, seed: "not-accepted" },
            { ...payment, value: (2n ** 256n).toString() },
          ]) {
            await expect(
              client.callTool({ name: "onedo_payment_prepare", arguments: args }),
            ).rejects.toThrow("Invalid fields")
          }
        }
      } finally {
        await client.close()
        await server.close()
      }
    }
    expect(() => createMcpServer("unknown")).toThrow()
  })
  it("never strips a requested PQ algorithm from an ECDSA signing call", () => {
    expect(
      SignTypedDataArgsSchema.safeParse({
        algorithm: "leanSPHINCS:160-v1",
        domain: {},
        types: {},
        message: {},
        primaryType: "A",
      }).success,
    ).toBe(false)
  })
  it("rejects invalid key and proof sizes and mixed message formats before RPC", async () => {
    const tool = smartAccountTools.find(
      (t) => t.definition.name === "verify_post_quantum_signature",
    )
    if (!tool) throw Error()
    const args = {
      chainId,
      verifier: wallet,
      verifierCodeHash: digest,
      kind: "frame",
      message: digest,
      publicKey: `0x${"11".repeat(40)}`,
      signature: `0x${"11".repeat(6772)}`,
    }
    for (const input of [
      args,
      { ...args, kind: "application", publicKey: digest },
      { ...args, kind: "application", signature: "0x12" },
      { ...args, kind: "application", message: args.publicKey },
    ]) {
      await expect(tool.execute(input)).rejects.toThrow()
    }
  })
})

describe("verification and routing", () => {
  it("checks all return bytes and preserves nonzero frame tails", async () => {
    let data: Hex = "0x1626ba7e"
    let last: Hex = "0x"
    const fake = ctx({
      getCode: async () => "0x1234",
      call: async (input: { data: Hex }) => {
        last = input.data
        return { data }
      },
    })
    expect(await verifyAccount(fake, pq, digest, "0xab")).toBe(false)
    data = concatHex([data, `0x${"00".repeat(28)}` as Hex])
    expect(await verifyAccount(fake, pq, digest, "0xab")).toBe(true)
    const message = concatHex([digest, "0x0000000000000001"])
    const args = {
      verifier: wallet,
      verifierCodeHash: digest,
      kind: "frame" as const,
      message,
      publicKey: message,
      signature: "0xab" as const,
    }
    data = encodeAbiParameters([{ type: "bool" }], [true])
    expect(await verifyLean(fake, args)).toBe(true)
    const decoded = decodeFunctionData({
      abi: parseAbi(["function verifyMessage(bytes,bytes,bytes)"]),
      data: last,
    })
    expect(decoded.args[1]).toBe(message)
    expect(await verifyLean(fake, { ...args, kind: "application", message: digest })).toBe(false)
    await expect(verifyLean(fake, { ...args, verifierCodeHash: keccak256("0x") })).rejects.toThrow(
      "code",
    )
  })
  it("rejects EOA, unknown delegation, wrong chain, expiry and mismatched code", async () => {
    for (const code of ["0x", `0xef0100${to.slice(2)}`, "0xab"]) {
      const fake = ctx({ getCode: async () => code })
      await expect(policy(fake, wallet)).rejects.toThrow()
      await expect(policy(fake, pq)).rejects.toThrow()
    }
    await expect(policy({ ...ctx({}), chainId: 1 }, pq)).rejects.toThrow("Hegota")
    await expect(prepare(ctx({}), { ...payment, deadline: "1000" })).rejects.toThrow("expiry")
  })
  it("keeps ordinary and PQ requests separate, including signer and domain", () => {
    const account = {
      wallet,
      chainId,
      blockNumber: 5n,
      algorithm: "ECDSA" as const,
      delegated: true,
      runtimeEcdsa: true,
      eoaAuthorityRetained: true,
      paymentSupported: true,
      sessionVersion: 1,
    }
    const typedData = { domain: { name: "test" }, types: {}, primaryType: "test", message: {} }
    const original = {
      account,
      request: { ...payment, chainId, nonce: "0" },
      typedData,
      authorizationHash: digest,
      signingDigest: digest,
    } as unknown as Awaited<ReturnType<typeof prepare>>
    const ordinary = browserRequest(original)
    expect(ordinary.method).toBe("eth_signTypedData_v4")
    expect(ordinary.params[0]).toBe(wallet)
    expect(JSON.parse(String(ordinary.params[1])).types.EIP712Domain).toHaveLength(4)
    const next = {
      ...original,
      account: {
        ...account,
        algorithm: "leanSPHINCS:160-v1" as const,
        keyEpoch: 0n,
        publicKey: digest,
        verifier: to as "0xc3B0E7cF9D18C47B86c669d58c6Ae49C628eaE45",
      },
    }
    expect(browserRequest(next).method).toBe("onedo_signPayment")
    expect(browserRequest(next).params).toEqual([original.request])
    const claim = { ...next, claimPurpose: "redpacket" as const }
    expect(browserRequest(claim).method).toBe("onedo_signTransfer")
    expect(browserRequest(claim).params).toEqual([{ ...original.request, purpose: "redpacket" }])
    const { value: _value, ...giftFields } = original.request
    const gift = {
      ...next,
      claimPurpose: "gift" as const,
      request: { ...giftFields, tokenId: "0" },
    }
    expect(browserRequest(gift).params).toEqual([{ ...giftFields, value: "0", purpose: "gift" }])
    expect(() => assertUnchanged(original, next)).toThrow()
    expect(() =>
      assertUnchanged(next, { ...next, account: { ...next.account, keyEpoch: 1n } }),
    ).toThrow()
    expect(() =>
      browserRequest({ ...next, account: { ...next.account, paymentSupported: false } }),
    ).toThrow()
  })
  it("derives app schemas locally and rejects invalid or extra fields", () => {
    const input = {
      wallet,
      primaryType: "TokenForTokenOrder" as const,
      message: {
        tokenIn: wallet,
        tokenOut: to,
        amountIn: "1",
        amountOut: "2",
        expiry: "2000000000",
        nonce: "0",
      },
    }
    const order = buildApp(input)
    expect(order.app).toBe("dex")
    expect(order.typedData.domain.verifyingContract).toBe(wallet)
    expect(order.authorizationHash).toBe(hashTypedData(order.typedData))
    expect(() => buildApp({ ...input, message: { ...input.message, amountIn: "-1" } })).toThrow()
    expect(() => buildApp({ ...input, message: { ...input.message, unknown: "0" } })).toThrow()
    expect(
      buildApp({
        wallet,
        primaryType: "NftForTokenOrder",
        message: {
          nft: wallet,
          erc20: to,
          tokenId: "1",
          tokenAmount: "4",
          expiry: "2000000000",
          nonce: "0",
        },
      }).app,
    ).toBe("nftMarket")
    const will = {
      wallet,
      primaryType: "WillPlan" as const,
      message: {
        expiresAt: "123",
        timeUnlock: "0",
        executorFeeBps: "10",
        triggerMode: "0",
        willVersion: "1",
        beneficiaries: [{ addr: to, weight: "1" }],
      },
    }
    expect(buildApp(will).typedData.types.Beneficiary).toHaveLength(2)
    expect(() => buildApp({ ...will, message: { ...will.message, expiresAt: "0" } })).toThrow()
    expect(() =>
      buildApp({ ...will, message: { ...will.message, executorFeeBps: "101" } }),
    ).toThrow()
  })
  it("does not query a session for an unknown account", async () => {
    await expect(sessionState(ctx({ getCode: async () => "0x" }), wallet, digest)).rejects.toThrow()
  })
})
