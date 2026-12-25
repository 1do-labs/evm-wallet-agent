import { expect, it } from "bun:test"
import { type Address, hashTypedData } from "viem"
import { runtimeCall } from "../../src/runtimes/onedo/execution.js"
import { managementCall, managementTypedData } from "../../src/runtimes/onedo/manage.js"
import vectors from "../fixtures/runtime-management-vectors.json"

for (const vector of vectors) {
  it(`sends the verified calldata preimage for ${vector.name} without changing its digest`, () => {
    const wallet = vector.message.wallet as Address
    const input = {
      wallet,
      deadline: vector.message.deadline,
      action:
        vector.name === "resetWill"
          ? { kind: "resetWill" as const }
          : {
              kind: "cancelOrder" as const,
              primaryType: vector.name,
              message: vector.order,
            },
    } as Parameters<typeof managementCall>[0]
    const call = managementCall(input)
    expect(call.data).toBe(vector.inner)
    const typed = managementTypedData(
      wallet,
      input.deadline,
      9n,
      runtimeCall(wallet, vector.app as Address, call.data),
    )
    expect(typed.clearSigningContext).toEqual(vector.clearSigningContext)
    expect(hashTypedData(typed)).toBe(vector.digest)
    const { clearSigningContext: _context, ...signed } = typed
    expect(hashTypedData(signed)).toBe(vector.digest)
  })
}
