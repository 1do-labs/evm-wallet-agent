import { expect, it } from "bun:test"
import { BrowserApproval } from "../../src/smart-accounts/approval.js"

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
