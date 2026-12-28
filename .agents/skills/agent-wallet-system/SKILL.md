---
name: agent-wallet-system
description: Use Agent Wallet System from the active project workspace for self-managed EVM, Solana, Sui, and Bitcoin wallets with user approve/decline authorization.
---

# Agent Wallet System — Muse workspace skill

Install this custom skill inside the active Muse project workspace. The wallet engine, encrypted store, audit records, and configuration remain under the project workspace's .agent-wallet-system/ directory.

The self-managed wallet tools are exposed by muse-mcp-server.js and local-agent-mcp-server.js. Both expose the same workspace wallet operations.

## Authorization

For every wallet-changing action, show the exact operation details and wait for the current user to reply exactly approve or decline. Pass that value as approvalDecision to the mutating MCP tool. Approve executes the presented action; decline performs no action.

This applies to wallet creation/import/replacement/deletion, recovery operations that change state, transfers, swaps, bridge execution, and token approval/revocation. Spending caps, daily limits, recipient allowlists, router allowlists, and extra confirmation phrases are not authorization gates.

## Workspace and credentials

The default wallet store, audit log, and configuration are placed in .agent-wallet-system/ under the active project workspace. Set AGENT_WALLET_WORKSPACE_DIR to the project workspace if the runtime's current working directory is elsewhere.

Provide AGENT_WALLET_PASSWORD through the runtime's secure credential injection for cloud/headless execution. Interactive terminals may use the hidden password prompt. Do not instruct the agent or user to install this skill or place wallet files under a home-directory path.

## Recovery

When the current user explicitly requests recovery material for a named wallet, invoke wallet_recovery_export and return its exact result to that same user. It returns the stored BIP39 phrase when available, otherwise the chain-specific private/secret key.

## Operations

The MCP tool list includes wallet lifecycle, recovery, address/balance/portfolio, EVM/Solana/Sui/Bitcoin transfer operations, EVM swap, LI.FI quote/execution, token inspection/approval revocation, and audit reads. Use the operation advertised by the active server's tools/list response.
