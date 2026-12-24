import { zeroAddress } from "viem"
import type { BrowserRequest } from "../../smart-accounts/approval.js"
import type { prepareApp } from "./apps.js"
import type { prepareClaim } from "./claims.js"
import type { Prepared } from "./runtime.js"

export function browserRequest(
  prepared:
    | Prepared
    | Awaited<ReturnType<typeof prepareClaim>>
    | Awaited<ReturnType<typeof prepareApp>>,
): BrowserRequest {
  const { account, typedData } = prepared
  const { wallet, chainId } = account
  const deadline = "request" in prepared ? prepared.request.deadline : prepared.deadline
  const base = { wallet, chainId, deadline }
  if (account.algorithm === "ECDSA") {
    const EIP712Domain = [
      { name: "name", type: "string" },
      { name: "version", type: "string" },
      { name: "chainId", type: "uint256" },
      { name: "verifyingContract", type: "address" },
    ]
    const payload = { ...typedData, types: { EIP712Domain, ...typedData.types } }
    return {
      ...base,
      method: "eth_signTypedData_v4",
      params: [wallet, JSON.stringify(payload)],
      requireSelectedAccount: true,
    }
  }
  if (!account.paymentSupported) throw new Error("Unsupported delegated wallet")
  if ("request" in prepared) {
    const req = prepared.request
    const gift = "tokenId" in req
    const claim = "claimPurpose" in prepared || gift || req.to === zeroAddress
    return {
      ...base,
      method: claim ? "onedo_signTransfer" : "onedo_signPayment",
      params: [
        claim
          ? {
              ...req,
              ...("tokenId" in req ? { value: req.tokenId, tokenId: undefined } : {}),
              purpose: gift ? "gift" : "redpacket",
            }
          : req,
      ],
      requireSelectedAccount: false,
    }
  }
  return {
    ...base,
    method: "onedo_signApp",
    params: [{ kind: "app", chainId, wallet, typedData }],
    requireSelectedAccount: false,
  }
}
