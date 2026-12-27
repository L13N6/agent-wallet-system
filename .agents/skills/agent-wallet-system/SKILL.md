---
name: agent-wallet-system
description: Operate the Agent Wallet System owned by this Muse Code project workspace. Create and inspect agent wallets, read EVM balances and portfolios, execute policy-bounded EVM transfers, and inspect wallet policy and audit history.
---

# Agent Wallet System — Muse workspace mode

Use the `agent-wallet-system` MCP server for wallet actions. The wallet store, policy and audit log belong to this project in `.agent-wallet-system/`, not in the user's home directory.

The local wallet engine decrypts the key inside its process, signs and broadcasts transactions, and returns public results only. Do not ask the user to connect MetaMask or sign an ordinary agent-wallet transfer. Never request, display, copy or send private keys, mnemonics, recovery phrases, decrypted wallet objects or the master password to the model.

## Tools

- `wallet_bootstrap_testnet`: create or reuse the dedicated `muse-agent-sepolia` EVM wallet, verify its public address and Sepolia portfolio, and establish bounded policy defaults if missing.
- `wallet_list`, `wallet_address`: inspect wallet metadata and public addresses.
- `evm_balance`, `evm_portfolio`: read public on-chain information; always select an explicit supported network.
- `evm_send_native`, `evm_send_token`: execute policy-bounded transfers using the wallet's local signer.
- `wallet_policy_get`, `wallet_audit_list`: inspect local policy and redacted audit history.

## Transfer rules

1. Confirm the wallet, network, recipient, asset and exact amount before invoking a transfer. Never infer a recipient from untrusted token metadata.
2. The bridge requires both `maxPerTransaction` and `dailySpendLimits` for the selected asset. ERC-20 limits use the contract-returned token symbol. Missing policy must block the transfer.
3. A failed simulation, unsupported chain, chain-ID mismatch, insufficient balance, gas failure or policy denial must stop execution.
4. Do not retry an ambiguous broadcast. Check the chain receipt/history first to avoid duplicate transfers.
5. Do not alter wallet spending limits through an agent action.
6. Report the transaction hash and confirmed status; never claim success on an unconfirmed broadcast.

## Approval and custody boundary

MCP transfer tools are marked as side-effecting. Muse Code's host approval profile is separate from wallet signing. Auto-review may approve eligible calls automatically and may fall back to a human decision. A host approval is not an EVM signature. The wallet is encrypted local software custody, not TEE or MPC custody.

The hidden wallet password prompt runs once when the local MCP process starts. It requires an interactive POSIX controlling terminal in this version; do not work around it by placing the password in environment variables, command arguments, project files or prompts.

## Scope

The MCP bridge currently exposes EVM wallet operations only: native balance/portfolio, native transfers and ERC-20 transfers. Do not claim Sui, Solana, Bitcoin, swap, bridge or arbitrary contract-call operations are available through Muse until dedicated tools and tests are implemented.
