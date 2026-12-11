# 架构 | Architecture

## 中文

仓库只负责通用 EVM 钱包能力。MCP 请求经过 Handler、Effects 和 Adapter，最后由 viem 访问链或签名。

```text
MCP stdio → server.ts → tools/handlers.ts
                         ├─ wallet / transaction / token / contract
                         └─ erc7702-handlers.ts → erc7702/runtime.ts → erc7702/adapter.ts
```

- `container.ts` 管理钱包、链、RPC 和依赖注入。
- `effects/` 实现余额、交易、代币和合约操作。
- `adapters/` 隔离 Wagmi、私钥和链实现。
- `erc7702/` 处理通用委托、授权签名、type-4 交易和回执。
- 协议部署地址、App 权限和专用 calldata 由协议自己的 MCP 仓库负责。

## English

This repository provides neutral EVM wallet capabilities. MCP requests flow through handlers, effects, and adapters before viem reads the chain or signs.

- `container.ts` owns wallet, chain, RPC, and dependency injection.
- `effects/` implements wallet, transaction, token, and contract operations.
- `adapters/` isolates Wagmi, private-key, and chain implementations.
- `erc7702/` handles generic delegation, authorization signing, type-4 transactions, and receipts.
- Protocol deployment addresses, app permissions, and protocol calldata belong in the protocol's own MCP repository.
