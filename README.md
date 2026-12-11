# evm-wallet-agent

本地运行的 EVM 钱包 MCP server。把钱包、网络、合约和 ERC-7702 操作提供给 Codex 等 MCP 客户端，同时让私钥留在本机。

A local EVM wallet MCP server for Codex and other MCP clients. It exposes wallet, network, contract, token, and ERC-7702 operations while keeping private keys on your machine.

## Use with Codex

### 1. Install Bun

Install [Bun](https://bun.sh/) 1.2+ and verify it:

```bash
bun --version
```

Node.js 20+ is also required for the build scripts.

### 2. Add the MCP server to Codex

The command below registers this server with the Codex CLI. Codex starts it locally when a session needs a wallet tool.

```bash
codex mcp add evm-wallet-agent -- bunx evm-wallet-agent@latest
```

To run the published package directly:

```bash
bunx evm-wallet-agent@latest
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

Protocol-specific Runtime Apps are separate MCP servers. This repository supplies the neutral wallet and signing boundary they can call; it does not embed a 1Do-specific app.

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
bunx biome check src/erc7702 test/erc7702
bun test test/erc7702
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
