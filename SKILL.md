---
name: agent-wallet-system
description: Custom workspace wallet skill for autonomous EVM, Solana, Sui, and Bitcoin wallet operations with user approve/decline authorization.
---

# Agent Wallet System

## Install in the active workspace

This is a custom skill. Keep the repository/skill and wallet data inside the active project workspace used by the agent runtime. Do not install it under a home-directory path.

~~~bash
npm ci
npm run test:all
~~~

The default encrypted wallet store and audit/configuration files are placed in the project workspace:

~~~text
.agent-wallet-system/
  wallets.enc
  audit.log
  policy.json
~~~

The wallet store default is resolved relative to this project. Set AGENT_WALLET_WORKSPACE_DIR to the agent's project workspace, or launch the process with that workspace as its current directory. AGENT_WALLET_STORE, AGENT_WALLET_AUDIT_LOG, and AGENT_WALLET_POLICY can point to workspace-relative or explicitly supplied paths.

For cloud/headless runtimes, provide AGENT_WALLET_PASSWORD through the platform's secure runtime credential injection. Interactive local terminal entry is also available. The password is not a skill install path and does not require a home-directory file.

## User approval rule

Every wallet-changing action uses exactly one user decision: approve or decline.

The agent presents the specific operation details and waits for the user's response. After approve, execute the exact presented operation. After decline, return without executing. Do not add spending limits, daily limits, recipient allowlists, router allowlists, extra confirmation phrases, or mode-specific prohibitions.

The local/Muse MCP tool schemas include an approvalDecision field for state-changing tools. Set it to approve only after the current user has explicitly replied approve; pass decline when they declined. The CLI uses the same words.

## Wallet operations and recovery

The skill exposes wallet creation, import, replacement, deletion, listing, address lookup, recovery export, balance/portfolio reads, transfers, token transfers, swaps, LI.FI quotes/execution, token-approval revocation, and audit reads through the adapter/MCP operations that are available in the installed version.

For a direct user request to recover a named wallet, invoke wallet_recovery_export and return the exact result to that same user. The export returns the stored BIP39 phrase when present; otherwise it returns the chain-specific private/secret key in its correct format.

## Agent adapter

~~~javascript
const { createAgentAdapter } = require('./index');

const wallet = createAgentAdapter({
  getPassword: async ({ walletName, network, purpose }) =>
    runtimeCredentials.getWalletPassword({ walletName, network, purpose }),
  getImportSecret: async ({ walletName, chain, purpose }) =>
    runtimeCredentials.getWalletImportMaterial({ walletName, chain, purpose }),
  confirm: async ({ prompt, details }) =>
    userApproval.request({ prompt, details, choices: ['approve', 'decline'] })
});
~~~

The host approval callback should return true for approve and false for decline.

## Current implementation scope

The wallet engine currently includes EVM networks registered in evm.js, Solana mainnet/devnet/testnet, Sui mainnet/testnet, and Bitcoin mainnet/testnet. Local/Muse MCP exposes wallet operations across these families. The Uniswap helper currently implements the V2-compatible swapExactTokensForETH path. LI.FI execution currently consumes a single-step executable quote. These are implementation scopes, not agent authorization rules.
