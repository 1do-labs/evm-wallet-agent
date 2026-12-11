# evm-wallet-agent

本地 MCP EVM 钱包代理。支持 EVM 钱包、合约、代币和通用 ERC-7702。

Local MCP wallet agent for EVM accounts, contracts, tokens, and generic ERC-7702.

## 快速开始 | Quick start

```bash
bunx evm-wallet-agent
```

```bash
claude mcp add evm-wallet-agent bunx evm-wallet-agent@latest
```

把测试私钥放入本地环境变量：

```text
WALLET_PRIVATE_KEY=0x...
```

然后对 Agent 说：

```text
连接我的钱包，切换到 Sepolia，查询余额。
Connect my wallet, switch to Sepolia, and check the balance.
```

私钥只在本地进程内存中使用。Private keys stay in the local process memory.

## 支持功能 | Features

- EVM 钱包、余额和交易 / wallets, balances, and transactions
- ERC-20 与 ERC-721 / ERC-20 and ERC-721
- 合约读取、模拟和写入 / contract reads, simulations, and writes
- 消息与 EIP-712 签名 / message and EIP-712 signing
- 自定义 EVM 网络 / custom EVM networks
- 通用 ERC-7702 授权 / generic ERC-7702 authorization

ERC-7702 工具：

```text
erc7702_status
erc7702_prepare_authorization
erc7702_sign_authorization
erc7702_activate
erc7702_wait_transaction
```

协议专用 Runtime App 不放在本仓库。Protocol-specific Runtime Apps belong in their own MCP repository.

## 开发 | Development

```bash
bun install
bun run typecheck:src
bun test test/erc7702
bun run build
```

自定义 RPC 使用 `EVM_RPC_URL_<chainId>`，例如 `EVM_RPC_URL_11155111`。

Use `EVM_RPC_URL_<chainId>` for a custom RPC endpoint.

架构见 [docs/architecture.md](docs/architecture.md) 和 [docs/erc7702.md](docs/erc7702.md)。

See [docs/architecture.md](docs/architecture.md) and [docs/erc7702.md](docs/erc7702.md).

## Windows note | Windows 注意事项

The package uses a cross-platform Node build script. On Windows, install Node.js 20+ and Bun, then run the same commands shown above. Custom RPC values use `EVM_RPC_URL_<chainId>` in both PowerShell and other shells.

本项目使用跨平台 Node 构建脚本。Windows 安装 Node.js 20+ 和 Bun 后，直接运行上面的命令即可。PowerShell 与其他终端都使用 `EVM_RPC_URL_<chainId>` 配置自定义 RPC。

## License

MIT
