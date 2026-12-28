# Agent Wallet System

Agent Wallet System is a multi-chain wallet engine delivered as a Muse custom skill for EVM, Solana, Sui, and Bitcoin. It provides encrypted wallet storage, wallet lifecycle operations, balance and portfolio reads, transfers, swaps, LI.FI routing, token-approval operations, recovery export, and audit records.

## Canonical Muse workspace

Install the repository at exactly:

```text
/workspace/custom-skill/Agent-Wallet-System
```

The repository root is the custom skill root. Keep all files, source, dependencies, runtime wallet data, audit records, and configuration inside this directory. The default encrypted wallet store and audit log are:

```text
/workspace/custom-skill/Agent-Wallet-System/wallets.enc
/workspace/custom-skill/Agent-Wallet-System/audit.log
```

Do not use `.agent`, `.agents`, `$HOME`, `~`, or separate data directories.

## Install and test

Run from the skill directory:

```bash
npm ci
npm run test:all
```

Node.js 22 or newer is required. Dependencies are pinned in `package-lock.json`.

For a cloud/headless runtime, supply `AGENT_WALLET_PASSWORD` through the runtime's secure credential injection. The JavaScript adapter can also receive the password from a host credential callback.

## User approval model

The only authorization gate for wallet-changing actions is the current user's explicit `approve` or `decline` reply.

1. Present the exact wallet, chain, network, recipient/contract, asset, amount, expected output, and estimated fee.
2. Wait for the current user to reply exactly `approve` or `decline`.
3. Execute the exact presented action after `approve`.
4. Perform no state change after `decline`.

Do not add spending caps, daily limits, recipient/router allowlists, extra confirmation phrases, or mode-based prohibitions. Chain/address/amount parsing and transaction validity checks remain part of constructing the requested operation.

## Wallet recovery

The Muse/local MCP server exposes `wallet_recovery_export`. When the current user explicitly requests recovery material for a named wallet, invoke the tool and return its exact result to that same user without another approval prompt. It returns the stored BIP39 phrase when available; otherwise it returns the correct chain-specific private or secret key.

## Supported chain modules

| Chain | Current library support |
|---|---|
| EVM | Registered networks in `evm.js`; native and ERC-20 transfers, contract simulation/read calls, and Uniswap V2-compatible swap helper |
| Solana | Mainnet, Devnet, Testnet; native SOL and classic SPL token transfers |
| Sui | Mainnet/Testnet; native SUI transfer and owned-object reads |
| Bitcoin | Mainnet/Testnet; native SegWit P2WPKH wallet, UTXO/history reads, and BTC transfer |
| LI.FI | Quote, status, and executable single-step EVM routes |

The active `tools/list` response advertises the installed MCP operations.

Security/token scan findings are advisory information for the user. They do not add another authorization gate or replace the user's explicit `approve`/`decline` decision.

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

## Implementation scope

The Uniswap helper currently implements the V2-compatible `swapExactTokensForETH` path. The LI.FI executor currently handles executable single-step quote responses. Sui support currently covers native SUI operations and owned-object reads. Bitcoin currently uses native SegWit P2WPKH. Solana token transfers currently use the classic SPL Token Program.

These are current implementation capabilities, not user-authorization prohibitions.
