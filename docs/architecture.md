# 架构 | Architecture

## 中文

钱包核心负责通用 EVM 能力与签名校验。可选适配器通过同一 MCP 入口注册，独立管理审批状态。

```text
MCP stdio → server.ts → tools/handlers.ts
                         ├─ wallet / transaction / token / contract
                         └─ erc7702-handlers.ts → erc7702/runtime.ts → erc7702/adapter.ts
```

- `container.ts` 管理钱包、链、RPC 和依赖注入。
- `effects/` 实现余额、交易、代币和合约操作。
- `adapters/` 隔离 Wagmi、私钥和链实现。
- `erc7702/` 处理通用委托、授权签名、type-4 交易和回执。
- `smart-accounts/` 提供 ERC-1271、leanSPHINCS 验签和本机浏览器审批。
- `runtimes/onedo/` 隔离部署地址、App 权限、签名域和协议专用 calldata。见[接入说明](smart-accounts.md)。

## English

This repository provides neutral EVM wallet capabilities. MCP requests flow through handlers, effects, and adapters before viem reads the chain or signs.

- `container.ts` owns wallet, chain, RPC, and dependency injection.
- `effects/` implements wallet, transaction, token, and contract operations.
- `adapters/` isolates Wagmi, private-key, and chain implementations.
- `erc7702/` handles generic delegation, authorization signing, type-4 transactions, and receipts.
- Optional adapters under `runtimes/` own protocol deployments, permissions, signing domains and calldata. They share one server with the neutral tools in `smart-accounts/`.
