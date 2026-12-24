import { expect, it } from "bun:test"
import { type Address, concatHex, type Hex, zeroAddress } from "viem"
import { chainId, verifier } from "../../src/runtimes/onedo/deployment.js"
import type { Policy } from "../../src/runtimes/onedo/runtime.js"
import { grantData, settlementData } from "../../src/runtimes/onedo/session.js"

const wallet = `0x${"11".repeat(20)}` as Address
const ordinary: Policy = {
  wallet,
  chainId,
  blockNumber: 1n,
  algorithm: "ECDSA",
  runtimeEcdsa: true,
  delegated: true,
  eoaAuthorityRetained: true,
  paymentSupported: true,
  sessionVersion: 1,
}
const pq: Policy = {
  ...ordinary,
  algorithm: "leanSPHINCS:160-v1",
  runtimeEcdsa: false,
  delegated: false,
  eoaAuthorityRetained: false,
  sessionVersion: 2,
  verifier,
  keyEpoch: 0n,
  publicKey: concatHex([wallet, wallet]),
}
const input = {
  wallet,
  payee: `0x${"22".repeat(20)}` as Address,
  token: zeroAddress,
  spendLimit: "100",
  sessionExpiresAt: "2000000000",
  key: { publicKey: `0x${"33".repeat(40)}` as Hex, nonce: `0x${"44".repeat(32)}` as Hex },
}

// Public vectors cross-checked with Core runtime-sdk/sessionpay and post-quantum.
it("retains the grant id, separates v1/v2 and binds rotated session settlements to the epoch", () => {
  const grant = grantData(pq, input)
  const { sessionKey, salt } = grant.typedData.message
  const legacy = grantData(ordinary, { ...input, key: { sessionKey, salt } })
  expect(legacy.sessionId).toBe(grant.sessionId)
  expect(legacy.hash).toBe("0x54ccf9f1445577f289916eacc8bfb57623e6bf6afa834c7096bf748a94764cda")
  expect(grant.hash).toBe("0xd859cb816c8b66e6f239107ca36b1ebdb82a3a399954365d1da5c86ef4a53e71")
  expect(settlementData(ordinary, grant.sessionId, "2").signingDigest).toBe(
    "0xd9543264daaccd849fd0f5af64c569d06751c9989123b397dfa6bbccc901c841",
  )
  expect(settlementData(pq, grant.sessionId, "2").signingDigest).toBe(
    "0x20fc104232653045fe8efedf260413604a29ef882338961807d167eda87bd5e4",
  )
  expect(settlementData({ ...pq, keyEpoch: 1n }, grant.sessionId, "2").signingDigest).toBe(
    "0xe5227bf6b563104436479c32c4d20f62cda6ed0849f5f5a93910e6aa7553f63f",
  )
  expect(() => grantData(ordinary, input)).toThrow()
  expect(() => grantData(pq, { ...input, key: { sessionKey, salt } })).toThrow()
  expect(() =>
    grantData(pq, { ...input, key: { ...input.key, publicKey: pq.publicKey } }),
  ).toThrow()
})
