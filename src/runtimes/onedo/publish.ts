import { type Hex, zeroAddress } from "viem"
import type { buildApp } from "./apps.js"
import { apps, chainId } from "./deployment.js"

// The model cannot choose an endpoint. Never forward a proof through a redirect.
export function apiOrigin() {
  const url = new URL(process.env.ONEDO_API_ORIGIN || "https://app.1do.io")
  const local =
    url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (
    (!local && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid 1Do API origin")
  return url.origin
}
export async function post(
  origin: string,
  path: string,
  body: unknown,
  method: "POST" | "PATCH" = "POST",
) {
  const result = await fetch(origin + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  })
  if (!result.ok) throw new Error("Storage rejected the request")
  const saved = (await result.json()) as {
    ok?: boolean
    orderHash?: string
    data?: { id?: string }
    id?: string
    key?: string
    digest?: string
  }
  if (saved.ok !== true) throw new Error("Storage confirmation missing")
  return saved
}

export function publication(
  input: Pick<ReturnType<typeof buildApp>, "app" | "authorizationHash" | "typedData">,
  signature: Hex,
) {
  const {
    app,
    authorizationHash: orderHash,
    typedData: { message: m, primaryType: type, domain },
  } = input
  const maker = domain.verifyingContract
  if (app === "will")
    return {
      path: "/api/will",
      body: { chainId, self: maker, plan: m, selfSig: signature, planHash: orderHash },
    }
  const base = {
    chainId,
    maker,
    logic: apps[app],
    signature,
    orderHash,
    meta: { source: "evm-wallet-agent" },
  }
  const end = { nonce: m.nonce, expiry: m.expiry }
  if (app === "dex") {
    const native = type === "NativeForTokenOrder"
    const order =
      type === "TokenForTokenOrder"
        ? m
        : {
            ...end,
            tokenIn: native ? zeroAddress : m.erc20,
            tokenOut: native ? m.erc20 : zeroAddress,
            amountIn: native ? m.nativeAmount : m.tokenAmount,
            amountOut: native ? m.tokenAmount : m.nativeAmount,
          }
    return { path: "/api/dex/orders", body: { ...base, order } }
  }
  const nft = (token: unknown, tokenId: unknown) => ({ assetType: 1, token, tokenId, amount: "1" })
  const payment = {
    assetType: 0,
    token: m.erc20 ?? zeroAddress,
    tokenId: "0",
    amount: m.tokenAmount ?? m.nativeAmount,
  }
  const item = nft(m.nft, m.tokenId)
  const [give, want] =
    type === "NftForNftOrder"
      ? [nft(m.giveNft, m.giveTokenId), nft(m.wantNft, m.wantTokenId)]
      : type.startsWith("Nft")
        ? [item, payment]
        : [payment, item]
  return { path: "/api/nftmarket/orders", body: { ...base, order: { ...end, give, want } } }
}

export async function publishApp(
  origin: string,
  input: Parameters<typeof publication>[0],
  signature: Hex,
) {
  const { path, body } = publication(input, signature)
  const saved = await post(origin, path, body)
  if (
    input.app === "will"
      ? !saved.data?.id
      : saved.orderHash?.toLowerCase() !== input.authorizationHash.toLowerCase()
  )
    throw new Error("Receipt mismatch")
  return input.authorizationHash
}
