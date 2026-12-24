# evm-wallet-agent

本地运行的 EVM 钱包 MCP server。把钱包、网络、合约和 ERC-7702 操作提供给 Codex 等 MCP 客户端，同时让私钥留在本机。

A local EVM wallet MCP server for Codex and other MCP clients. It exposes wallet, network, contract, token, and ERC-7702 operations while keeping private keys on your machine.

## Use with Codex

### 1. Install the release

Use Node.js 20+ and npm to install the GitHub release:

```bash
npm install -g https://github.com/1do-labs/evm-wallet-agent/releases/download/v0.6.0/evm-wallet-agent-v0.6.0.tgz
```

Version 0.6.0 adds browser signing for PQ NFT gifts and bearer redpackets, confirmed transaction synchronization and receipt retry tools. With the optional 1Do adapter, configure `ONEDO_API_ORIGIN` to point at a trusted Core server. Confirming an order publishes an executable signature. See [storage and signing](docs/smart-accounts.md) before approving.

Building from source also requires [Bun](https://bun.sh/). See [smart accounts](docs/smart-accounts.md) for local paths and the optional 1Do adapter.

### 2. Add the MCP server to Codex

The command below registers this server with the Codex CLI. Codex starts it locally when a session needs a wallet tool.

```bash
codex mcp add evm-wallet-agent -- evm-wallet-agent
```

For Hegotá Devnet-0 with 1Do enabled, use this registration in place of the command above:

```bash
codex mcp add evm-wallet-agent --env EVM_WALLET_RUNTIMES=1do --env EVM_RPC_URL_705632405=https://rpc.hegota-devnet-0.ethpandaops.io -- evm-wallet-agent
```

Check the registration with:

```bash
codex mcp list
```

### 3. Configure a test wallet

Import a test-only private key through the wallet tools, or provide it to the local process as an environment variable:

```bash
WALLET_PRIVATE_KEY=0x...
```

PowerShell:

```powershell
$env:WALLET_PRIVATE_KEY = "0x..."
codex
```

Use a funded test account on Sepolia or Anvil first. Never put a production private key in a repository, shell history, issue, or prompt. The key is read by the local MCP process and is not sent to a hosted service by this package.

### 4. Ask Codex

Start Codex and use plain language:

```text
Connect my test wallet, switch to Sepolia, and show the native balance.

Read the ERC-20 balance for 0x... on Sepolia.

Prepare an ERC-7702 authorization for implementation 0x..., show me the
authorization, and wait for my approval before submitting anything.
```

For write operations, review the target, chain, value, calldata, and gas before approving the request.

## What this server provides

- Wallet connection, accounts, native balances, and transactions
- ERC-20 and ERC-721 reads and transfers
- Contract reads, simulations, and writes
- Message and EIP-712 signing
- Custom EVM networks through `EVM_RPC_URL_<chainId>`
- Generic ERC-7702 status, authorization, signing, activation, and receipt tools

ERC-7702 tools:

```text
erc7702_status
erc7702_prepare_authorization
erc7702_sign_authorization
erc7702_activate
erc7702_wait_transaction
```

### Smart accounts and optional runtimes

The local server includes ERC-1271 account checks and leanSPHINCS verification. Runtime adapters
are opt-in. The built-in 1Do adapter uses Hegotá Devnet-0 and needs no second MCP registration.
See [smart accounts](docs/smart-accounts.md) for local build instructions, approval flow and limits.

普通 7702 与抗量子账户可以在同一进程中使用。设置 `EVM_WALLET_RUNTIMES=1do` 启用
1Do 工具。签名由浏览器钱包确认，MCP 不接收抗量子种子。见[使用说明](docs/smart-accounts.md)。

## Network configuration

Set a chain-specific RPC endpoint when the default endpoint is not suitable:

```bash
EVM_RPC_URL_11155111=https://...
```

The suffix is the numeric chain ID. Keep RPC URLs private when they contain credentials.

## Develop and verify locally

```bash
bun install --frozen-lockfile
bun run typecheck:src
bunx biome check src/erc7702 test/erc7702 src/smart-accounts src/runtimes test/smart-accounts
bun test test/erc7702 test/smart-accounts
bun run build
```

Architecture and ERC-7702 details:

- [docs/architecture.md](docs/architecture.md)
- [docs/erc7702.md](docs/erc7702.md)

## Troubleshooting

- **Codex cannot see the tools:** run `codex mcp list`, remove a stale entry with `codex mcp remove evm-wallet-agent`, then add it again.
- **No wallet is connected:** import a test key through the wallet tools or set `WALLET_PRIVATE_KEY` before Codex starts the server.
- **RPC errors:** set `EVM_RPC_URL_<chainId>` for the active chain and retry.
- **Windows:** install Bun and Node.js 20+, then use the PowerShell environment-variable example above. The same build and test commands work on Windows.

## License

MIT
