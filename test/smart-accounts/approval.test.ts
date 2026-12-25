import { expect, it } from "bun:test"
import { runInNewContext } from "node:vm"
import { hashTypedData } from "viem"
import { BrowserApproval } from "../../src/smart-accounts/approval.js"
import vectors from "../fixtures/runtime-management-vectors.json"

const request = {
  chainId: 705632405,
  wallet: "test",
  deadline: "2000000000",
  method: "onedo_signPayment",
  requireSelectedAccount: false,
  params: [{ value: "123" }],
}
const post = (url: string, body: string, origin = new URL(url).origin) =>
  fetch(url, { method: "POST", headers: { origin, "content-type": "text/plain" }, body })

it("keeps external wallet requests standard and preserves the management digest", async () => {
  for (const isOneDo of [true, false]) {
    const vector = vectors[0]
    const typed = {
      domain: vector.domain,
      types: vector.types,
      primaryType: vector.primaryType,
      message: vector.message,
      clearSigningContext: vector.clearSigningContext,
    }
    const approval = new BrowserApproval()
    const { url } = await approval.open(
      {
        ...request,
        wallet: vector.message.wallet,
        deadline: "4102444800",
        method: "eth_signTypedData_v4",
        requireSelectedAccount: true,
        params: [vector.message.wallet, JSON.stringify(typed)],
      },
      4,
      async () => true,
    )
    try {
      const html = await (await fetch(url)).text()
      const script = html.match(/<script nonce="[^"]+">([\s\S]*)<\/script>/)?.[1]
      if (!script) throw Error("Approval script is missing")
      const elements: Record<string, { onclick?: () => Promise<void>; before: () => void }> = {}
      const document = {
        querySelector: (selector: string) => {
          elements[selector] ??= { before() {} }
          return elements[selector]
        },
        createElement: () => ({}),
      }
      let signed: typeof typed | undefined
      const ethereum = {
        isOneDo,
        request: async ({ method, params }: { method: string; params: string[] }) => {
          if (method === "eth_requestAccounts") return [vector.message.wallet]
          if (method === "eth_chainId") return "0x2a0f1895"
          if (method !== "eth_signTypedData_v4") throw Error("Unexpected RPC")
          signed = JSON.parse(params[1])
          return "0x12345678"
        },
      }
      runInNewContext(script, {
        document,
        window: { ethereum },
        location: { href: url },
        fetch: async () => ({ ok: true, status: 204 }),
      })
      await elements["#sign"].onclick?.()
      expect(signed?.clearSigningContext).toEqual(isOneDo ? typed.clearSigningContext : undefined)
      expect(hashTypedData(signed as Parameters<typeof hashTypedData>[0])).toBe(vector.digest)
    } finally {
      approval.close()
    }
  }
})

it("serves one page, requires the local origin and returns only verified status", async () => {
  const approval = new BrowserApproval()
  const { url } = await approval.open(request, 4, async (proof) => proof === "0x12345678")
  try {
    await expect(approval.open(request, 4, async () => true)).rejects.toThrow("pending")
    expect(new URL(url).hostname).toBe("127.0.0.1")
    const page = await fetch(url)
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    expect(await page.text()).toContain("onedo_signPayment")
    expect((await fetch(url)).ok).toBe(false)
    expect((await post(url, "start", "https://unknown.example")).status).toBe(403)
    expect((await post(url, "start")).ok).toBe(true)
    expect((await post(url, "0x12345678")).ok).toBe(true)
    expect(approval.status()).toEqual({ status: "verified" })
  } finally {
    approval.close()
  }
})
it("closes on rejection, bad proofs, cancellation or timeout", async () => {
  for (const body of ["cancel", "0x12345678", "0xab"]) {
    const approval = new BrowserApproval()
    const { url } = await approval.open(request, 4, async () => false)
    await (await fetch(url)).text()
    await post(url, "start")
    await post(url, body)
    expect(approval.status().status).toBe(body === "cancel" ? "cancelled" : "failed")
  }
  const pending = new BrowserApproval(20)
  await pending.open(request, 4, async () => true)
  await Bun.sleep(60)
  expect(pending.status().status).toBe("expired")
})

it("waits for the verified receipt and allows retrying a failed synchronization", async () => {
  const approval = new BrowserApproval()
  const hash = `0x${"1".repeat(64)}` as `0x${string}`
  let tries = 0
  const { url } = await approval.open(
    request,
    4,
    async () => ({ stored: "digest" }),
    async (tx) => {
      expect(tx).toBe(hash)
      if (tries++ === 0) throw Error("temporary")
    },
  )
  try {
    await (await fetch(url)).text()
    await post(url, "start")
    expect((await post(url, "0x12345678")).ok).toBe(true)
    expect(approval.status().status).toBe("verified")
    expect((await post(url, `receipt:${hash}`)).status).toBe(409)
    expect(approval.status().status).toBe("verified")
    expect((await post(url, `receipt:${hash}`)).ok).toBe(true)
    expect(approval.status()).toEqual({ status: "confirmed", stored: "digest", txHash: hash })
  } finally {
    approval.close()
  }
})
