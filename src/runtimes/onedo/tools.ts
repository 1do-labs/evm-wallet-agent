import { maxUint256 } from "viem"
import { z } from "zod"
import { BrowserApproval } from "../../smart-accounts/approval.js"
import { address, bytes, defineTool } from "../../smart-accounts/tools.js"
import { proofBytes, verifyAccount } from "../../smart-accounts/verification.js"
import { appArgs, prepareApp, quote, sessionState } from "./apps.js"
import { browserRequest } from "./browser.js"
import { claimTools } from "./claims.js"
import { chainId } from "./deployment.js"
import { settlement } from "./execution.js"
import { flashTest } from "./flash.js"
import { manage, manageArgs } from "./manage.js"
import { apiOrigin, post, publishApp } from "./publish.js"
import { appStatus, assertUnchanged, hegota, prepare, verifyPayment } from "./runtime.js"
import { grantArgs, prepareGrant, prepareSettlement } from "./session.js"

const uint = z
  .string()
  .regex(/^[1-9][0-9]{0,77}$/)
  .refine((value) => BigInt(value) <= maxUint256)
const payment = { wallet: address, asset: address, to: address, value: uint, deadline: uint }

export function oneDoTools() {
  const approval = new BrowserApproval(600_000)
  return {
    close: () => approval.close(),
    tools: [
      ...claimTools(approval),
      defineTool(
        "onedo_transfer_sync",
        "Verify a confirmed payment, redpacket or Gift receipt and synchronize its stored status. No signature is accepted.",
        { id: z.string().regex(/^[a-f0-9]{64}$/), txHash: bytes(32) },
        async (input) => post(apiOrigin(), "/api/signed-transfers", input, "PATCH"),
      ),
      defineTool(
        "onedo_will_sync",
        "Verify a Will execution or reset receipt and synchronize the saved plans.",
        {
          wallet: address,
          txHash: bytes(32),
          planHash: bytes(32).optional(),
          reset: z.boolean().optional(),
        },
        async ({ reset, ...input }) => {
          if ((reset && input.planHash) || (!reset && !input.planHash))
            throw new Error("Choose reset or a plan hash")
          return post(apiOrigin(), reset ? "/api/will/invalidation" : "/api/will/executions", {
            ...input,
            chainId,
          })
        },
      ),
      defineTool(
        "onedo_order_sync",
        "After a confirmed fill or cancellation, synchronize the published order. The API checks the transaction receipt and the matching on-chain event.",
        {
          market: z.enum(["dex", "nftmarket"]),
          orderHash: bytes(32),
          txHash: bytes(32),
          status: z.enum(["filled", "cancelled"]),
        },
        async ({ market, ...receipt }) => {
          await post(apiOrigin(), `/api/${market}/orders`, receipt, "PATCH")
          return { synced: true, ...receipt }
        },
      ),
      defineTool(
        "onedo_app_manage",
        "Request a wallet confirmation for cancelling an order or invalidating ALL current Will plans. Requires a separate transaction confirmation.",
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
          const origin = apiOrigin()
          const approvalLink = await approval.open(
            {
              ...browserRequest(prepared),
              storage: { origin, action: "服务端验证支付授权，仅存入摘要，不保存可执行签名" },
            },
            prepared.account.runtimeEcdsa ? 65 : proofBytes,
            async (proof) => {
              const tx = await verifyPayment(await hegota(), prepared, proof)
              if (!tx) return false
              const saved = await post(origin, "/api/signed-transfers", {
                ...prepared.request,
                purpose: "payment",
                signature: proof,
              })
              if (saved.id !== prepared.authorizationHash.slice(2)) return false
              return { ...tx, stored: prepared.authorizationHash }
            },
            async (txHash) =>
              post(
                origin,
                "/api/signed-transfers",
                { id: prepared.authorizationHash.slice(2), txHash },
                "PATCH",
              ),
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
        "Sign and publish a DEX or NFT order or save a Will to the configured 1Do service. Optional execute enables a separately confirmed native purchase from the connected account, or Will execution for specified ERC-20 tokens.",
        {
          ...appArgs,
          execute: z.boolean().optional(),
          tokens: z.array(address).min(1).max(20).optional(),
        },
        async (input) => {
          const prepared = await prepareApp(await hegota(), input)
          if (input.execute || input.tokens) settlement(prepared, "0x", input.tokens)
          const origin = apiOrigin()
          const link = await approval.open(
            {
              ...browserRequest(prepared),
              storage: {
                origin,
                action:
                  prepared.app === "will" ? "保存已签署的 Will 计划" : "公开发布可成交的签名订单",
              },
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
              const stored = await publishApp(origin, current, proof)
              return { stored, ...(input.execute ? settlement(current, proof, input.tokens) : {}) }
            },
            input.execute
              ? async (txHash) => {
                  if (prepared.app === "will")
                    await post(origin, "/api/will/executions", {
                      wallet: input.wallet,
                      planHash: prepared.authorizationHash,
                      txHash,
                    })
                  else
                    await post(
                      origin,
                      `/api/${prepared.app === "dex" ? "dex" : "nftmarket"}/orders`,
                      { orderHash: prepared.authorizationHash, status: "filled", txHash },
                      "PATCH",
                    )
                }
              : undefined,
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
        "Check local approval status. Verified means signature accepted. Confirmed means the transaction receipt was synchronized.",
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
