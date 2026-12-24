import { expect, it } from "bun:test"
import { decodeFunctionData, parseAbi, toFunctionSelector, zeroAddress } from "viem"
import { buildApp } from "../../src/runtimes/onedo/apps.js"
import { apps } from "../../src/runtimes/onedo/deployment.js"
import { settlement } from "../../src/runtimes/onedo/execution.js"
import { managementCall } from "../../src/runtimes/onedo/manage.js"

const wallet = "0x1111111111111111111111111111111111111111"
const asset = "0x2222222222222222222222222222222222222222"
const base = { nativeAmount: "15", expiry: "123", nonce: "1" }
const dex = {
  primaryType: "TokenForNativeOrder",
  message: { ...base, erc20: asset, tokenAmount: "25" },
} as const
const nft = {
  primaryType: "NftForNativeOrder",
  message: { ...base, nft: asset, tokenId: "57" },
} as const
function prepared(order: Omit<Parameters<typeof buildApp>[0], "wallet">) {
  return { ...buildApp({ wallet, ...order }), account: { wallet } } as Parameters<
    typeof settlement
  >[0]
}
const abi = parseAbi(["function executeRuntimeApp(address app,bytes data) payable returns (bytes)"])
it("routes purchases through the maker Runtime with the exact native price", () => {
  for (const [order, app, selector] of [
    [
      dex,
      apps.dex,
      "fillSignedTokenForNativeOrderAsBuyer((address,uint256,uint256,uint256,uint256),bytes)",
    ],
    [
      nft,
      apps.nftMarket,
      "fillSignedNftForNativeOrderAsBuyer((address,uint256,uint256,uint256,uint256),bytes)",
    ],
  ] as const) {
    const tx = settlement(prepared(order), "0x1234")
    expect(tx.to).toBe(wallet)
    expect(tx.value).toBe("0xf")
    const [target, data] = decodeFunctionData({ abi, data: tx.data }).args
    expect(target.toLowerCase()).toBe(app.toLowerCase())
    expect(data.slice(0, 10)).toBe(toFunctionSelector(selector))
  }
  expect(() => settlement(prepared({ ...dex, primaryType: "NativeForTokenOrder" }), "0x")).toThrow()
  expect(() => settlement(prepared(nft), "0x", [asset])).toThrow()
})
it("requires a distinct, non-empty list of Will assets", () => {
  const plan = prepared({
    primaryType: "WillPlan",
    message: {
      expiresAt: "42",
      timeUnlock: "0",
      executorFeeBps: "0",
      triggerMode: "0",
      willVersion: "2",
      beneficiaries: [{ addr: wallet, weight: "1" }],
    },
  })
  expect(() => settlement(plan, "0x")).toThrow()
  expect(() => settlement(plan, "0x", [zeroAddress])).toThrow()
  expect(() => settlement(plan, "0x", [asset, asset])).toThrow()
  expect(settlement(plan, "0x", [asset]).value).toBe("0x0")
})
it("builds only the intended management call", () => {
  const args = { wallet, deadline: "123" } as const
  const reset = managementCall({ ...args, action: { kind: "resetWill" } })
  expect(reset).toEqual({ id: "will", data: toFunctionSelector("resetWill()") })
  const cancel = managementCall({ ...args, action: { kind: "cancelOrder", ...dex } })
  expect(cancel.id).toBe("dex")
  expect(cancel.data.slice(0, 10)).toBe(
    toFunctionSelector(
      "cancelSignedTokenForNativeOrder((address,uint256,uint256,uint256,uint256))",
    ),
  )
})
