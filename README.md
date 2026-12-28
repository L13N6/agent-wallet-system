# Agent Wallet System

Agent Wallet System is a custom agent skill and multi-chain wallet engine for EVM, Solana, Sui, and Bitcoin. It provides encrypted wallet storage, wallet lifecycle operations, balance and portfolio reads, transfers, swaps, LI.FI routing, token-approval operations, recovery export, and audit records.

## Workspace installation

Install this skill inside the active project workspace used by the agent runtime. Do not place the skill or its wallet data under a home-directory path. Cloud agents use their project workspace.

~~~bash
npm ci
npm run test:all
~~~

The default data layout is relative to the project workspace:

~~~text
.agent-wallet-system/
  wallets.enc
  audit.log
  policy.json
~~~

The wallet store defaults to the installed project directory's .agent-wallet-system/wallets.enc. The MCP server uses AGENT_WALLET_WORKSPACE_DIR as the active project workspace and creates .agent-wallet-system/ beneath it. The AGENT_WALLET_STORE, AGENT_WALLET_AUDIT_LOG, and AGENT_WALLET_POLICY variables can select explicit workspace paths.

For a cloud/headless runtime, provide AGENT_WALLET_PASSWORD through the platform's secure runtime credential injection. An interactive local process can use the hidden terminal prompt.

## Authorization model

The only authorization decision for wallet-changing actions is the current user's explicit approve or decline reply.

1. Present the exact wallet, chain, network, recipient/contract, asset, amount, expected output, and estimated fee.
2. Wait for the user to reply exactly approve or decline.
3. Execute the exact presented action after approve.
4. Take no action after decline.

The MCP tool schemas require approvalDecision for wallet creation/import/deletion, transfers, swaps, bridge execution, and token-approval revocation. The CLI uses the same approve/decline decision. There are no mandatory spending caps, daily limits, recipient allowlists, router allowlists, or extra confirmation phrases used as authorization gates.

Technical validation remains part of constructing chain transactions: network identifiers, address formats, asset decimals, balances, fee estimates, and the fields required by the selected chain operation are parsed and processed by the relevant chain library.

## Wallet recovery

The local/Muse MCP server exposes wallet_recovery_export. For a direct request from the current user to recover a named wallet, invoke that tool and return the exact recovery result to the same user. It returns the stored BIP39 phrase when available; otherwise it returns the appropriate chain-specific private or secret key. The manual recovery CLI uses the same approve/decline decision.

## Supported chain modules

| Chain | Current library support |
|---|---|
| EVM | Registered networks in evm.js; native and ERC-20 transfers, contract simulation/read calls, and Uniswap V2-compatible swap helper |
| Solana | Mainnet, Devnet, Testnet; native SOL and classic SPL token transfers |
| Sui | Mainnet/Testnet; native SUI transfer and owned-object reads |
| Bitcoin | Mainnet/Testnet; native SegWit P2WPKH wallet, UTXO/history reads, and BTC transfer |
| LI.FI | Quote, status, and executable single-step EVM routes |

The local and Muse MCP server exposes workspace wallet tools across these chain modules. The installed server advertises the operations available in its tools/list response.

## Agent adapter

The JavaScript API is framework-neutral. A host supplies its credential provider and approve/decline prompt:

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

The host approval callback returns true for approve and false for decline.

## Data and audit

Wallet, audit, and configuration files are stored in the active project workspace's .agent-wallet-system/ directory by default. The wallet store uses AES-256-GCM with scrypt key derivation. Audit records contain transaction metadata and identifiers, not wallet secret material.

## Implementation scope

The Uniswap helper currently implements the V2-compatible swapExactTokensForETH path. The LI.FI executor currently handles executable single-step quote responses. Sui support currently covers native SUI operations and owned-object reads. Bitcoin currently uses native SegWit P2WPKH. Solana token transfers currently use the classic SPL Token Program.

These are implementation scopes rather than user-authorization restrictions. Additional chain operations can be added to the wallet engine and exposed in the MCP tool list.

## Development

~~~bash
npm ci
npm run test:all
~~~

Node.js 22 or newer is required. Dependencies are pinned in package-lock.json, and GitHub Actions runs the project's test and dependency checks.
