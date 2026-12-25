import { randomBytes } from "node:crypto"
import { createServer } from "node:http"
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js"
import type { Hex } from "viem"

// One local page per approval. Signing and confirmation stay in the injected wallet.
// The local verifier sees the proof in memory. The MCP client only sees approval status.
type Verification =
  | boolean
  | {
      stored?: string
      link?: string
      to?: Hex
      data?: Hex
      value?: Hex
      result?: "bytes" | "wrapped"
    }
export class BrowserApproval {
  constructor(private readonly ttlMs = 180000) {}
  private stop?: () => void
  private state = "idle"
  private stored?: string
  private txHash?: Hex

  status() {
    return {
      status: this.state,
      ...(this.stored ? { stored: this.stored } : {}),
      ...(this.txHash ? { txHash: this.txHash } : {}),
    }
  }

  close() {
    this.stop?.()
  }

  async open(
    input: BrowserRequest,
    proofBytes: number,
    verify: (proof: Hex) => Promise<Verification>,
    syncReceipt?: (hash: Hex) => Promise<unknown>,
  ) {
    if (this.stop) throw new McpError(ErrorCode.InvalidRequest, "Close the pending approval first")
    const path = `/${randomBytes(24).toString("hex")}`
    const nonce = randomBytes(18).toString("base64")
    let host = ""
    const finish = (state: string) => {
      if (this.stop !== cancel) return
      this.state = state
      this.stop = undefined
      clearTimeout(timer)
      server.close()
    }
    const cancel = () => finish("cancelled")
    const server = createServer(
      { requestTimeout: 10000, headersTimeout: 5000 },
      async (req, res) => {
        res.setHeader("Cache-Control", "no-store")
        res.setHeader("Referrer-Policy", "no-referrer")
        res.setHeader("X-Content-Type-Options", "nosniff")
        res.setHeader(
          "Content-Security-Policy",
          `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; script-src 'nonce-${nonce}'`,
        )
        if (this.stop !== cancel || req.headers.host !== host || req.url !== path) {
          res.writeHead(404).end()
          return
        }
        if (req.method === "GET" && this.state === "waiting") {
          this.state = "opened"
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page(nonce, input))
          return
        }
        if (
          req.method !== "POST" ||
          req.headers.origin !== `http://${host}` ||
          req.headers["content-type"] !== "text/plain" ||
          !["opened", "signing", ...(syncReceipt ? ["verified"] : [])].includes(this.state)
        ) {
          res.writeHead(403).end()
          return
        }
        const readyForReceipt = this.state === "verified"
        const readyForProof = this.state === "signing"
        this.state = "verifying"
        try {
          let body = ""
          for await (const chunk of req) {
            body += chunk.toString()
            if (body.length > Math.max(74, 2 + proofBytes * 2)) throw new Error("Oversized proof")
          }
          if (readyForReceipt) {
            if (!syncReceipt || !/^receipt:0x[0-9a-f]{64}$/i.test(body))
              throw Error("Invalid receipt")
            const hash = body.slice(8) as Hex
            try {
              await syncReceipt(hash)
            } catch {
              this.state = "verified"
              res.writeHead(409).end()
              return
            }
            this.txHash = hash
            finish("confirmed")
            res.writeHead(204).end()
            return
          }
          if (body === "start" && !readyForProof && this.stop === cancel) {
            this.state = "signing"
            res.writeHead(204).end()
            return
          }
          if (body === "cancel") {
            cancel()
            res.writeHead(204).end()
            return
          }
          if (
            !readyForProof ||
            this.stop !== cancel ||
            !(
              input.transactionProof
                ? /^0x(?:[0-9a-f]{2})+$/i
                : new RegExp(`^0x[0-9a-fA-F]{${proofBytes * 2}}$`)
            ).test(body)
          )
            throw new Error("Invalid approval")
          const verified = await verify(body as Hex)
          if (!verified || this.stop !== cancel) throw new Error("Invalid approval")
          if (typeof verified === "object") this.stored = verified.stored
          if (syncReceipt) this.state = "verified"
          else finish("verified")
          if (verified === true) res.writeHead(204).end()
          else
            res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(verified))
        } catch {
          finish("failed")
          res.writeHead(400).end()
        }
      },
    )
    this.txHash = undefined
    this.stored = undefined
    this.state = "waiting"
    this.stop = cancel
    const timer = setTimeout(() => finish("expired"), this.ttlMs)
    timer.unref()
    await new Promise<void>((resolve, reject) => {
      server.once("error", (error) => {
        finish("failed")
        reject(error)
      })
      server.listen(0, "127.0.0.1", resolve)
    })
    const bound = server.address()
    if (!bound || typeof bound === "string" || this.stop !== cancel) {
      server.close()
      throw new Error("Local approval unavailable")
    }
    host = `127.0.0.1:${bound.port}`
    server.unref()
    return { url: `http://${host}${path}`, expiresInSeconds: this.ttlMs / 1000, broadcast: false }
  }
}

export type BrowserRequest = {
  chainId: number
  wallet: string
  deadline: string
  method: string
  params: unknown[]
  requireSelectedAccount: boolean
  external?: boolean
  transactionProof?: boolean
  storage?: { origin: string; action: string }
  execution?: { operation: string; tokens?: string[] }
}
function page(nonce: string, input: BrowserRequest) {
  const config = JSON.stringify(input).replaceAll("<", "\\u003c")
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><title>Wallet approval</title>
<h2>确认钱包签名</h2><p>请核对链、账户、资产、金额（最小单位）、权限和到期时间。授权可能允许他人转移资产，请妥善保管。</p>
<pre id="fields"></pre><button id="sign">连接钱包并请求签名</button> <button id="cancel">取消</button>
<p id="status"></p><textarea aria-label="已验证的授权" hidden readonly rows="8" cols="80"></textarea>
<p id="payment"></p><button id="submit" hidden>在钱包中确认并发送交易</button>
<script nonce="${nonce}">
const request = ${config}
const sign = document.querySelector("#sign"), cancel = document.querySelector("#cancel")
const statusText = document.querySelector("#status")
const {method,params} = request
const external = document.createElement("textarea")
if(request.external) {
  external.placeholder="仅粘贴外部钱包签出的 0x 签名，严禁输入私钥、助记词或种子"
  external.cols=80
  external.rows=4
  sign.before(external)
  sign.textContent="验证签名并生成领取链接"
}
const display = request.requireSelectedAccount ? JSON.parse(params[1]) : params[0]
document.querySelector("#fields").textContent = JSON.stringify({method,details:display,storage:request.storage,execution:request.execution},null,2)
const send = body => fetch(location.href,{method:"POST",headers:{"Content-Type":"text/plain"},body})
cancel.onclick = () => {
  sign.disabled = cancel.disabled = true
  statusText.textContent = "已取消"
  send("cancel").catch(()=>{})
}
sign.onclick = async () => {
  sign.disabled = cancel.disabled = true
  try {
    const wallet = window.ethereum
    const accounts = request.external ? [] : await wallet.request({method:"eth_requestAccounts"})
    if ((!request.external && !accounts.length) ||
      (request.requireSelectedAccount && accounts[0].toLowerCase() !== request.wallet.toLowerCase())) throw Error()
    if ((!request.external && Number(await wallet.request({method:"eth_chainId"})) !== request.chainId) ||
      (request.deadline !== "0" && Date.now()/1000 >= Number(request.deadline))) throw Error()
    if (!(await send("start")).ok) throw Error()
    statusText.textContent = "请在钱包中核对并确认"
    // 1Do display metadata is optional and outside the EIP-712 signed fields.
    // Other wallets keep their standard RPC payload and confirmation behavior.
    let signingParams = params
    if (method === "eth_signTypedData_v4" && !wallet.isOneDo) {
      const typed = JSON.parse(params[1])
      const {clearSigningContext, ...standard} = typed
      if (clearSigningContext) signingParams = [params[0], JSON.stringify(standard)]
    }
    const response = request.external ? external.value.trim() : await wallet.request({method, params: signingParams})
    external.value = ""
    if (request.transactionProof && response?.to?.toLowerCase() !== request.wallet.toLowerCase()) throw Error()
    const signature = request.transactionProof ? response.data : response
    if (typeof signature !== "string") throw Error()
    const result = await send(signature)
    if (!result.ok) {
      statusText.textContent="签名验证或入库未完成，请先核对订单哈希和数据库。未发送交易。"
      return
    }
    const out = document.querySelector("textarea[readonly]")
    out.value = JSON.stringify({request,signature})
    out.hidden = false
    statusText.textContent = "签名验证通过，尚未广播。授权仅显示在此页面。"
    if (result.status === 200) {
      const tx = await result.json()
      if(tx.stored) statusText.textContent="签名验证通过，已入库 " + tx.stored + "。尚未广播。"
      if(tx.link) {
        out.value=tx.link
        statusText.textContent+=" 请仅向预期领取人分享此链接。"
      }
      if(!tx.to) return
      const from = accounts[0]
      const payment = document.querySelector("#payment")
      const submit = document.querySelector("#submit")
      const transaction = {from,to:tx.to,data:tx.data,value:tx.value??"0x0"}
      const check = async () => {
        const current = await wallet.request({method:"eth_accounts"})
        if (current[0]?.toLowerCase() !== from.toLowerCase() ||
          tx.to.toLowerCase() !== request.wallet.toLowerCase() ||
          Number(await wallet.request({method:"eth_chainId"})) !== request.chainId ||
          Date.now()/1000 >= Number(request.deadline)) throw Error()
        const simulated = await wallet.request({method:"eth_call",params:[transaction,"latest"]})
        const offset = "0".repeat(62) + "20"
        const empty = offset + "0".repeat(64)
        const expected = tx.result === "wrapped" ? offset + "0".repeat(62) + "40" + empty :
          tx.result === "bytes" ? empty : "0".repeat(63) + "1"
        if (simulated !== "0x" + expected) throw Error()
        return BigInt(await wallet.request({method:"eth_estimateGas",params:[transaction]}))
      }
      try {
        const gas = await check()
        payment.textContent = "预计 Gas 用量 " + gas + "，发送账户 " + from + "，交易目标 " + tx.to + "，发送原生币 " + BigInt(transaction.value) + " wei"
        submit.hidden = false
        submit.onclick = async () => {
          submit.disabled = true
          let submittedHash
          try {
            await check()
            const hash = await wallet.request({method:"eth_sendTransaction",params:[transaction]})
            if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw Error()
            submittedHash = hash
            statusText.textContent = "交易已提交，尚未确认。交易哈希 " + hash
            let receipt
            for(let i=0;i<90;i++){
              receipt=await wallet.request({method:"eth_getTransactionReceipt",params:[hash]})
              if(receipt) break
              await new Promise(resolve=>setTimeout(resolve,1000))
            }
            if(!receipt) {statusText.textContent="交易等待确认，请凭交易哈希稍后同步 " + hash;return}
            if(receipt.status!=="0x1"){statusText.textContent="交易已回滚，业务操作未完成。"+hash;return}
            const synced=await send("receipt:"+hash)
            statusText.textContent=synced.ok ? "交易已确认，数据库已同步。交易哈希 "+hash : "交易已确认，数据库同步待重试。请保留交易哈希 "+hash

          } catch {
            statusText.textContent = submittedHash ? "交易待核对，请保留交易哈希 " + submittedHash : "未确认交易提交，请在钱包中检查状态。"
          }
        }
      } catch {
        payment.textContent = "交易模拟或费用估算未通过，未发送交易。"
      }
    }
  } catch {
    statusText.textContent = "签名已取消、已过期或未通过验证。请检查钱包与网络。"
    send("cancel").catch(()=>{})
  }
}
</script></html>`
}
