# 一个钱包 MCP，按需启用 Runtime

默认启动只提供通用 EVM 工具和合约签名检查。运行时适配器在本机进程内工作，不会启动第二个 MCP，只有签名发布及回执同步等操作才会访问配置的 1Do API。可安装 GitHub Release 的 v0.6.2 包，或按下面的步骤从源码构建。确认新入口可列出 onedo_runtime_status 后，可用 `codex mcp remove 1do` 移除旧的单独注册，重启客户端加载新配置。

## 本地启动

```sh
bun install --frozen-lockfile
bun run build
```

Codex 配置示例。替换编译产物路径。已有同名入口时修改原配置，避免注册两次。

```toml
[mcp_servers."evm-wallet-agent"]
command = "node"
args = ["C:/path/to/evm-wallet-agent/dist/cli.js"]

[mcp_servers."evm-wallet-agent".env]
EVM_WALLET_RUNTIMES = "1do"
EVM_RPC_URL_705632405 = "https://rpc.hegota-devnet-0.ethpandaops.io"
```

移除 `EVM_WALLET_RUNTIMES` 可关闭 1Do。通用验证工具使用明确的链 ID 和本机配置的 RPC。1Do 适配器只连接 Hegotá Devnet-0，优先使用上述环境变量，默认使用同一公开 RPC。它不会切换通用钱包工具的网络。RPC 可看到公开地址、调用数据及待验证签名，请选择可信端点。

## 测试顺序

本地回归使用 `bun test test/erc7702 test/smart-accounts`。需要只读验证真实链时，设置 `HEGOTA_READ_ONLY=1` 并运行 `bun test test/smart-accounts/hegota.test.ts`。历史付款测试需要支持历史状态的 Devnet-0 RPC，测试网重置后需要更新部署记录和测试交易。

1. 调用 `onedo_runtime_status`，传入 `wallet`。普通 7702 要匹配已登记的实现和代码哈希。独立 PQ 合约要匹配部署记录、验证器、ERC-7913 签名者和公钥。实验性 PQ 委托还会核对委托目标和绑定账户，该地址保留原 EOA 权限，仅开放读取及会话预览。
2. 调用 `onedo_payment_prepare`，传入 `wallet`、`asset`、`to`、`value`、`deadline`。原生币资产使用零地址，金额和 Unix 秒时间戳使用十进制字符串。付款账户和收款人必须明确。核对 nonce、签名算法、业务摘要和签名摘要。
3. 使用同样的字段调用 `onedo_payment_request`。用安装了相应钱包的本机浏览器打开链接。链接仅供本人打开一次，十分钟内有效，禁止分享或预抓取。普通 7702 选择与钱包一致的地址，使用 `eth_signTypedData_v4`。独立 PQ 账户通过 1Do 扩展的 `onedo_signPayment` 签名。密码和签名计数由钱包管理。
4. 本地进程复核链、权限、nonce、期限及 ERC-1271。通过后，页面会显示可执行的授权，切勿粘贴到聊天。支付页面在模拟和估算成功后提供独立的发送按钮。点击后还需在钱包确认 Gas 付款账户和交易。拿到哈希后再查回执。只有成功回执才能证明结算成功。
5. `onedo_approval_status` 的 verified 表示验签和保存成功，confirmed 表示交易成功且数据库已同步，txHash 是链上交易哈希。关闭链接使用 `onedo_approval_cancel`，这不会撤回已发送给钱包的请求、已生成的签名或已发送的交易。已签名的授权可能在到期前被使用。

## 能力边界

| 工具 | 用途 |
| --- | --- |
| `verify_contract_signature` | 用 ERC-1271 检查账户是否接受业务摘要及签名 |
| `verify_post_quantum_signature` | 传入可信验证器和代码哈希。leanSPHINCS:160-v1 使用 40 字节公钥、6772 字节签名。application 接收 32 字节签名摘要，frame 保留完整 40 字节消息。只验签，不提交帧 |
| `onedo_app_prepare`、`onedo_app_request` | 准备和请求 DEX、NFTMarket 订单或 Will 计划签名。检查 App 启用、Registry 许可、代码哈希及 Will 版本。独立 PQ 使用 `onedo_signApp`。签名通过后发布订单或保存计划，执行交易另行确认 |
| `onedo_app_manage` | 普通 7702 和独立 PQ 账户可使用 cancelOrder 取消指定订单，或 resetWill 作废当前版本的全部 Will 计划。签名后另行确认交易 |
| `onedo_flashloan_prepare_test` | 仅为已登记测试借款人的所有者构建一笔借还 1 个最小单位 TestUSDC 的交易。若原先禁用，将在同一批次启用并关闭。需要外部签名器与发送方 |
| `onedo_flashloan_quote` | 报告指定 ERC-20 在登记的贷款合约上的流动性、费用和还款额。钱包的执行权限需另查 |
| `onedo_session_status` | 通过账户 executeRuntimeApp 只读查询会话累计金额和撤销状态 |
| `onedo_session_prepare_grant` | 读取实际会话验证器。普通 v1 使用 sessionKey 和 salt，PQ v2 使用独立 publicKey 和 nonce。只准备授权 |
| `onedo_session_prepare_settlement` | 按版本及 keyEpoch 生成会话摘要。仅检查已付金额和撤销状态，未验证 grant、限额及授权期限，不签名或结算 |

通用 `sign_message`、`sign_typed_data` 和 7702 授权工具保留传统签名语义。不要将 PQ 请求送到这些工具。适配器不接收秘密种子，不支持原生帧广播、证明聚合或永久关闭 EOA 权限。

## 请求交易

仅在 `onedo_app_request` 显式设置 `execute: true` 时才会请求结算。签名后先模拟，再由连接的账户单独确认发送。对 TokenForNativeOrder、NftForNativeOrder，连接账户也是买家，支付原生币并收取资产。其他订单只提供签名。WillPlan 还要提供 `tokens`，列出本次分配的 ERC-20 合约，不能重复。激活计划后，其他人可按该计划继续执行。使用 resetWill 前请检查当前版本下的所有计划。

v0.4.0 的历史测试包含 6 笔公开交易，保存在 [只读测试](https://github.com/1do-labs/evm-wallet-agent/blob/v0.4.0/test/smart-accounts/hegota.test.ts)。覆盖 ERC-8112 支付、两笔原生币买入、Will 激活与重置以及测试闪电贷。前五项操作通过浏览器扩展确认，闪电贷使用独立测试签名器。只读测试不会再次签名。

## 数据入库和领取链接

v0.6.0 支持 `ONEDO_API_ORIGIN`。默认值是 `https://app.1do.io`。本机联调可设为 `http://127.0.0.1:3317` 并启动 Core。请先确认所选服务支持 Hegotá 与新版接口。领取链接使用同一个来源，本机地址仅适合本机验证。MCP 不需要数据库密码。

- `*_prepare` 仅预览。签名通过后，订单携带可执行签名公开发布，Will 交给 Core 保存。付款授权先向 Core 提交验证，数据库只保留摘要与签名指纹。审批状态中的 `stored` 是入库摘要，不能当成链上交易哈希。
- `onedo_order_sync` 接收 market、orderHash、txHash、status。成交或取消后用成功交易的哈希同步，Core 会核验链上事件。
- `onedo_redpacket_prepare/create/create_link` 对应 ERC-8112。金额 value 使用最小单位。 `onedo_gift_prepare/create/create_link` 对应 ERC-8114，传入 NFT 合约 asset 和 tokenId。两者都需要 wallet、to 和秒级 deadline。零地址收款表示持链接可领，备注不参与签名。
- 普通 7702 使用浏览器 EIP-712 签名。独立 PQ 使用 onedo_signTransfer 支持指定收款及持链接领取的红包和 Gift，钱包展示授权用途、收款人、资产、金额或 tokenId。使用 create_link 时另传预览中的 nonce，在本地确认页输入签名。MCP 参数中不要传签名、种子或领取链接。
- Core 验签后使用 AES-GCM 加密领取信息。数据库保存密文，解密密钥放在链接的 # 后，只在本地确认页展示完整链接。服务器验证时能接触签名原文，必须使用可信服务。请仅分享给预期收件人。相同资产和收款人的授权可能共用 nonce，领取其中一笔会影响其他授权。


## 交易确认与重试

本地审批页在钱包发送交易后等待回执，成功后自动同步 Core。支付记录保存摘要、签名指纹、status、txHash 和 confirmedAt。红包和 Gift 的领取页自动同步，网络暂时失败时仅在本机排队保存记录 ID 和交易哈希，下次打开领取页重试。链上确认成功后不会重新发送交易。

- `onedo_transfer_sync` 使用领取记录 ID 或支付摘要去掉 0x 的 ID，配合 txHash 重试同步。Core 校验收据成功、目标账户、调用类型及签名指纹。
- `onedo_will_sync` 使用 wallet、planHash、txHash 同步执行。重置时省略 planHash，设置 reset 为 true，Core 根据账户发出的 WillReset 事件取消旧版本计划并禁用触发器。
- DEX 和 NFTMarket 自动执行后同步成交，取消操作同步 cancelled。同步失败可使用 `onedo_order_sync` 重试。请保留原交易哈希。
- 本阶段没有改动 Session Pay，也未实现原生帧广播或 EIP-8288 聚合。应用签名与将来的帧消息继续分开管理。

## 管理操作 Clear Sign 与可重复验收

`onedo_app_manage` 为普通 7702 的 ExecuteWithSig 请求附带调用数据原文，作为顶层 `clearSigningContext.call`。它位于 EIP-712 签名字段之外，不改变签名摘要。新版 1Do 钱包校验链、账户、目标、金额及数据哈希，再解码固定 App 的规范调用，显示订单取消字段或 Will 全版本重置范围。PQ 确认页使用同一业务解码器。

本地审批页仅向标记为 `isOneDo` 的 provider 传递这一显示上下文。其他钱包收到标准 EIP-712 对象，继续使用其自身显示能力。旧版 1Do 钱包可能拒绝该扩展字段，需要升级钱包后使用增强确认。钱包标记仅影响显示元数据的传输，不承担验签或权限判断。

Core 的 [钱包验收指南](https://github.com/1do-labs/1do-core/blob/main/docs/wallet-acceptance.md) 统一说明配置、CI 无资金回归及显式启用的 Hegotá 浏览器管理测试。[业务验证记录](https://github.com/1do-labs/1do-core/blob/main/docs/wallet-chain-closure.md) 保留公开交易证据。签名种子、密码与浏览器资料不进入仓库。

闪电贷继续保留为测试演示。固定测试回调合约与 owner 绑定，不为任意钱包自动部署或替换公共辅助合约。SessionPay 本轮不调整，原生帧与 EIP-8288 仍未接入。
