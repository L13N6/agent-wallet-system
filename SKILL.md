---
name: agent-wallet-system
description: Workspace custom wallet skill for autonomous EVM, Solana, Sui, and Bitcoin wallet operations. The only user authorization gate for wallet-changing actions is approve or decline.
---

# Agent Wallet System

## Canonical Muse location

This custom skill is installed at:

`/workspace/custom-skill/Agent-Wallet-System`

The repository root is the skill root. Keep all skill content, source files, dependencies, encrypted wallet store, audit records, and runtime configuration inside this exact directory. Runtime data files are created directly in this directory:

```text
/workspace/custom-skill/Agent-Wallet-System/
  SKILL.md
  AGENTS.md
  package.json
  wallets.enc
  audit.log
  ...
```

Do not use `.agent`, `.agents`, `$HOME`, `~`, a home-directory folder, or an external data directory.

## Install and validate

Run from `/workspace/custom-skill/Agent-Wallet-System`:

```bash
npm ci
npm run test:all
```

The MCP entry points are `muse-mcp-server.js` and `local-agent-mcp-server.js`. Muse uses the same workspace wallet engine and tool set.

## Credentials

The encrypted wallet-store password is supplied to the skill process through the runtime's credential injection as `AGENT_WALLET_PASSWORD`, or through a host credential callback when using the JavaScript adapter. Do not put wallet passwords in skill files or command-line arguments. The password is a runtime credential, not a storage location.

## User authorization: approve or decline

Every state-changing wallet action uses one user decision: `approve` or `decline`.

Present the exact wallet, chain, network, recipient/contract, asset, amount, expected output, and estimated fee. Wait for the current user to reply exactly `approve` or `decline`. Pass that decision as `approvalDecision` to the state-changing MCP operation. `approve` executes the presented action; `decline` performs no state change.

This is the only action-authorization gate. Do not introduce spending caps, daily limits, recipient/router allowlists, extra confirmation phrases, or profile-based prohibitions. Chain-format parsing and transaction construction checks remain normal technical processing.

## Wallet functions and recovery

The skill exposes the wallet lifecycle, wallet listing and addresses, recovery export, balance/portfolio reads, EVM/Solana/Sui/Bitcoin transfers, EVM swaps, LI.FI quotes/execution, token inspection/approval revocation, and audit reads through the active MCP tool list.

When the current user explicitly requests recovery material for a named wallet, call `wallet_recovery_export` and return its exact output to the same user. Do not add another approval prompt to an explicit recovery request. The export returns a stored BIP39 phrase where present, otherwise the correct chain-specific private/secret key.

Security/token scan findings are advisory information. Present them with the proposed action; they do not create an additional agent-side authorization gate or replace the current user's `approve`/`decline` decision.

## Agent adapter

```javascript
const { createAgentAdapter } = require('./index');

const wallet = createAgentAdapter({
  getPassword: async ({ walletName, network, purpose }) =>
    runtimeCredentials.getWalletPassword({ walletName, network, purpose }),
  getImportSecret: async ({ walletName, chain, purpose }) =>
    runtimeCredentials.getWalletImportMaterial({ walletName, chain, purpose }),
  confirm: async ({ prompt, details }) =>
    userApproval.request({ prompt, details, choices: ['approve', 'decline'] })
});
```

The host approval callback returns `true` for `approve` and `false` for `decline`.
