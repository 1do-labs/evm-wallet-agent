// Public deployment pins from 1do-core/packages/deployments/hegota-devnet-0.json.
// Never use a caller-supplied implementation, chain or verifier for wallet approval.
export const chainId = 705632405
export const rpc = "https://rpc.hegota-devnet-0.ethpandaops.io"
export const ordinary = {
  implementation: "0x7CCF368690d64Ffea66487e8A9619E4770cdbd86",
  codeHash: "0x370ece2ab61ab3fca61f86c90e8985a8537bc240dd5272d4df72d724161bc772",
} as const
export const accounts = {
  "0xd388fe218760f1a3a53ba2db7cf15ce3ffdaf40b":
    "0x23775573506e95c41af1f603afde02065632bc8b1c549d013d34debf2658e1a3",
  "0x2724d5d09bbc2858ac732f55a748da85d713a0c8":
    "0x5fef428298039c46929e5a02f06d6edbd1eb4fb1892913c23e211af11162140a",
} as const
export const verifier = "0xc3B0E7cF9D18C47B86c669d58c6Ae49C628eaE45"
export const verifierCodeHash = "0x71e19ada3a497d20cff1182e3e79056836741280f521c25d38daf4206cb25129"
export const delegate = {
  wallet: "0xd9Cb05fb2db88ec84ef3F8207A8Be0E9d4c0f78f",
  implementation: "0x4B2129d9bE1802c28569E6e0b5924A227c1d15FE",
  codeHash: "0xe2ceda5af827f868284f8a2688a78ab089aa536dca6de054d788db69884372a1",
} as const
export const registry = "0x79ff450171628665c9bA5a1226485f909BC3339b"
export const appCode = {
  flashLoan: "0x5e861e9f08b771f2646c0c4c4273e1bb971ffe37405405e53cb30c65890e0d62",
  dex: "0x281d83b66f21f4345d7e4b970be08055684ee6599900a138f0e2c5320d174f72",
  nftMarket: "0x49acae336e107d7250c5520ab94ee521d8ae91b271aaf0b026c4ee6b4e92bc8c",
  will: "0x2542d1391e5f5185d73d4aafb81aff6134555579009311a89afb6c3bcf665ba1",
  sessionPay: "0x594cc95586f12bfb152e896d9ca109ec9faf952c6560a8169530666fcf3ec682",
} as const
export const apps = {
  dex: "0x5E9d62a5B9E6607A6F7203fBdEc6097143a4718A",
  nftMarket: "0x0c5D744Bca354Dfd274EaB02C1562018d6d1892D",
  will: "0x8cFd90a5D6A66f6f402E8E6006c33777E52FfdeC",
  sessionPay: "0x0feB1C5FB425FD84215ee62DA0740A6e188F8551",
  flashLoan: "0xDDB066fD5A977Ea0C35cdd7115a22196854c777a",
} as const
