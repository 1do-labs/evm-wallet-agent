import { describe, expect, test } from "bun:test"
import { parseErc7702DelegationTarget } from "../../src/erc7702/runtime.js"

describe("generic ERC-7702 helpers", () => {
  test("parses delegation targets", () => {
    expect(parseErc7702DelegationTarget(`0xef0100${"11".repeat(20)}`)).toBe(`0x${"11".repeat(20)}`)
    expect(parseErc7702DelegationTarget("0x6001600055")).toBeUndefined()
  })
})
