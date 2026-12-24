import { maxUint256 } from "viem"
import { z } from "zod"
import { BrowserApproval } from "../../smart-accounts/approval.js"
import { address, bytes, defineTool } from "../../smart-accounts/tools.js"
import { proofBytes, verifyAccount } from "../../smart-accounts/verification.js"
import { appArgs, prepareApp, quote, sessionState } from "./apps.js"
import { browserRequest } from "./browser.js"
import { settlement } from "./execution.js"
import { flashTest } from "./flash.js"
import { manage, manageArgs } from "./manage.js"
import { appStatus, assertUnchanged, hegota, prepare, verifyPayment } from "./runtime.js"
import { grantArgs, prepareGrant, prepareSettlement } from "./session.js"

const uint = z
  .string()
  .regex(/^[1-9][0-9]{0,77}$/)
  .refine((value) => BigInt(value) <= maxUint256)
const payment = { wallet: address, asset: address, to: address, value: uint, deadline: uint }

export function oneDoTools() {
  const approval = new BrowserApproval()
  return {
    close: () => approval.close(),
    tools: [
      defineTool(
        "onedo_app_manage",
        "Request a direct PQ wallet confirmation for cancelling an order or invalidating ALL current Will plans. Requires a separate transaction confirmation.",
        manageArgs,
        async (input) => manage(approval, input),
      ),
      defineTool(
        "onedo_flashloan_prepare_test",
        "Prepare an atomic, one-unit Hegota test loan for the registered borrower owner. Includes temporary permission when necessary. External account approval required.",
        { wallet: address },
        async (input) => flashTest(await hegota(), input.wallet),
      ),
      defineTool(
        "onedo_flashloan_quote",
        "Read the pinned 1Do lender's ERC-20 liquidity and fee. Does not imply wallet permission.",
        { token: address, amount: uint },
        async ({ token, amount }) => quote(await hegota(), token, BigInt(amount)),
      ),
      defineTool(
        "onedo_session_prepare_grant",
        "Prepare a Session Pay grant from a public session key. Uses v1 for ordinary accounts and v2 for PQ. Does not create a key or sign.",
        grantArgs,
        async (input) => prepareGrant(await hegota(), input),
      ),
      defineTool(
        "onedo_session_prepare_settlement",
        "Preview a cumulative session digest. Checks revocation and paid amount only. Does not verify a grant, sign or settle.",
        { wallet: address, sessionId: bytes(32), newTotalPaid: uint },
        async (input) =>
          prepareSettlement(await hegota(), input.wallet, input.sessionId, input.newTotalPaid),
      ),
      defineTool(
        "onedo_runtime_status",
        "Read pinned 1Do Hegota Devnet-0 account policy and Runtime App enablement / Registry permissions.",
        { wallet: address },
        async ({ wallet }) => appStatus(await hegota(), wallet),
      ),
      defineTool(
        "onedo_payment_prepare",
        "Preview 1Do ERC-8112 on Hegota Devnet-0. Use smallest-unit decimal strings and Unix seconds. No signing.",
        payment,
        async (input) => prepare(await hegota(), input),
      ),
      defineTool(
        "onedo_payment_request",
        "Create a one-use review link. The user can sign and separately send an ERC-8112 payment in the browser wallet. Show the link to the user. Do not fetch it.",
        payment,
        async (input) => {
          const prepared = await prepare(await hegota(), input)
          const approvalLink = await approval.open(
            browserRequest(prepared),
            prepared.account.runtimeEcdsa ? 65 : proofBytes,
            async (proof) => verifyPayment(await hegota(), prepared, proof),
          )
          return { ...prepared, ...approvalLink }
        },
      ),
      defineTool(
        "onedo_app_prepare",
        "Preview a 1Do DEX, NFT Market order or Will plan with current Runtime permissions. Use decimal strings.",
        appArgs,
        async (input) => prepareApp(await hegota(), input),
      ),
      defineTool(
        "onedo_app_request",
        "Request a DEX, NFT or Will signature. Optional execute enables a separately confirmed native purchase from the connected account, or Will execution for specified ERC-20 tokens.",
        {
          ...appArgs,
          execute: z.boolean().optional(),
          tokens: z.array(address).min(1).max(20).optional(),
        },
        async (input) => {
          const prepared = await prepareApp(await hegota(), input)
          if (input.execute || input.tokens) settlement(prepared, "0x", input.tokens)
          const link = await approval.open(
            {
              ...browserRequest(prepared),
              execution: input.execute
                ? { operation: prepared.typedData.primaryType, tokens: input.tokens }
                : undefined,
            },
            prepared.account.runtimeEcdsa ? 65 : proofBytes,
            async (proof) => {
              const ctx = await hegota()
              const current = await prepareApp(ctx, input)
              assertUnchanged(prepared, current)
              if (!(await verifyAccount(ctx, input.wallet, current.authorizationHash, proof)))
                return false
              return input.execute ? settlement(current, proof, input.tokens) : true
            },
          )
          return { ...prepared, ...link }
        },
      ),
      defineTool(
        "onedo_session_status",
        "Read Session Pay version, cumulative amount and revocation for a session ID.",
        { wallet: address, sessionId: bytes(32) },
        async (input) => sessionState(await hegota(), input.wallet, input.sessionId),
      ),
      defineTool(
        "onedo_approval_status",
        "Check local approval status only. Verified does not mean paid.",
        {},
        async () => approval.status(),
      ),
      defineTool(
        "onedo_approval_cancel",
        "Close the local approval link. Does not revoke an existing signature.",
        {},
        async () => {
          approval.close()
          return approval.status()
        },
      ),
    ],
  }
}
