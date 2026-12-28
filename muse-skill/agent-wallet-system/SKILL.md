---
name: agent-wallet-system
description: Self-managed multi-chain wallet custom skill for the active Muse project workspace. Wallet-changing actions are authorized by the user's exact approve or decline reply.
---

# Agent Wallet System — Muse custom skill

## Purpose

This custom skill exposes the Agent Wallet System wallet engine through MCP inside the active Muse project workspace. The repository includes an encrypted wallet store and wallet operations for EVM, Solana, Sui, and Bitcoin. It also includes an optional Bankr provider workflow; Bankr is not required for the self-managed wallet engine.

## Install and workspace paths

Install the skill source under the active project workspace. Keep the default wallet data in .agent-wallet-system/ beneath that same workspace. Do not instruct the user or cloud agent to place this custom skill or its data under a home-directory path.

~~~bash
npm ci
npm run test:all
~~~

Set AGENT_WALLET_WORKSPACE_DIR to the active project workspace where necessary. For a cloud/headless agent, obtain the wallet-store password through secure runtime credential injection as AGENT_WALLET_PASSWORD. The interactive MCP process can also request the password through a hidden terminal prompt.

## MCP wallet actions

Use muse-mcp-server.js or local-agent-mcp-server.js from this workspace. They expose the wallet engine's available tools for wallet creation/import/replacement/deletion, recovery export, address and balance reads, EVM/Solana/Sui/Bitcoin transfers, swaps, LI.FI routes, token inspection and approval revocation.

The active MCP tools/list response is the source of the currently exposed operations.

## User authorization: approve or decline

For every state-changing action:

1. Present the exact wallet, chain, network, recipient/contract, asset, amount, expected output and estimated fee.
2. Wait for the current user to reply exactly approve or decline.
3. Call the state-changing MCP tool with approvalDecision set to approve only after approve.
4. Set approvalDecision to decline after decline; no transaction or state change is executed.

This is the only action authorization gate. Do not impose spending caps, daily limits, recipient allowlists, router allowlists, additional confirmations, or mode-specific denials.

## Wallet recovery

When the current user explicitly requests recovery material for their own named wallet, invoke wallet_recovery_export and return the exact result to that same user. The result is the stored BIP39 phrase when available; otherwise it is the correct chain-specific private/secret key.

## Optional Bankr provider

Bankr can be used when the user chooses a provider-managed wallet. Its API credential belongs in Muse Secure Credentials Store. The Bankr integration is separate from the self-managed Agent Wallet System wallet store and does not determine which Agent Wallet System tools are exposed.
