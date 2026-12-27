---
name: agent-wallet-system
description: Agent-agnostic encrypted wallet engine for EVM-compatible networks and Solana. Use through its JavaScript API or interactive CLI for wallet generation, balances, native/token transfers, contract interaction and supported swaps.
---

# Agent Wallet System

## Framework compatibility
- This project has no dependency on OpenClaw, Hermes, Claude Code, or a proprietary agent runtime.
- Any agent host that can run Node.js commands or import local JavaScript modules can integrate it.
- Use the JavaScript API or createAgentAdapter() for programmatic integrations. Use the CLI for direct interactive operation.
- The agent adapter requires host-provided secure password retrieval and user approval callbacks. Never expose secrets to the model or conversation history.
- The repository does not currently include an MCP server or vendor-specific plugin.

## Install
Requires Node.js 22 or newer:

~~~bash
npm install
npm run test:all
~~~

## Wallet store
The default encrypted file is ~/.agent-wallet-system/wallets.enc. Set AGENT_WALLET_STORE to select another location.

For existing wallets from the former OpenClaw-only default path:

~~~bash
export AGENT_WALLET_STORE="$HOME/.openclaw/skills/web3/wallets.enc"
~~~

Back up the encrypted file before changing paths.

## Wallet generation and recovery
~~~bash
node generate.js <wallet-name>
node generate-solana.js <wallet-name>
node recovery.js <wallet-name>
~~~

Recovery export requires the store password and the exact phrase EXPORT RECOVERY. Secret material is printed only in the local terminal for offline backup.

## CLI commands
~~~bash
node wallet-cli.js evm balance <wallet> [network]
node wallet-cli.js evm send-native <wallet> <network> <to> <amount>
node wallet-cli.js evm send-token <wallet> <network> <token> <to> <amount>
node wallet-cli.js evm swap <wallet> <network> <tokenIn> <amount> [router]

node wallet-cli.js solana balance <wallet> [network]
node wallet-cli.js solana send <wallet> <network> <to> <amount>
node wallet-cli.js solana send-token <wallet> <network> <mint> <to> <amount>
~~~

EVM network keys: ethereum, ethereum-sepolia, bsc, polygon, base, arbitrum, optimism, robinhood, robinhood-testnet, ink, ink-sepolia.

## Generic agent adapter
Provide callbacks from the host runtime:

~~~javascript
const { createAgentAdapter } = require('./index');

const wallet = createAgentAdapter({
  getPassword: async ({ walletName, purpose }) => secureSecretStore.get(walletName, purpose),
  confirm: async ({ phrase, prompt }) => userApproval.request({ phrase, prompt })
});
~~~

The password provider must use a secure local credential mechanism. The confirmation provider must show the transaction details and require explicit user approval. Do not forward passwords, keys, mnemonics or decrypted wallet objects to the LLM.

## Transaction controls
- EVM chain ID is checked against the selected network before signing.
- Native and ERC-20 transfers estimate gas and verify balances.
- Swap quote and minimum output are displayed before approval or execution.
- Swap approvals are exact-amount only; non-zero allowances are reset through a separate confirmation.
- Default swap slippage is 100 bps (1%); accepted range is 1-1000 bps.
- Solana sends are simulated and check transaction fees and associated token account rent.
- Amounts are parsed from decimal strings using integer arithmetic.

## Supported networks
- EVM: Ethereum, Ethereum Sepolia, BNB Smart Chain, Polygon, Base, Arbitrum, Optimism, Robinhood Chain and Ink. Ethereum Sepolia, Robinhood Chain Testnet and Ink Sepolia are registered for testing.
- Solana: Mainnet, Devnet and Testnet.

## Support boundaries
- Swap helper supports V2-compatible swapExactTokensForETH routers with wrapped-native output.
- Solana SPL transfer currently supports the classic SPL Token Program; Token-2022 extensions and transfer hooks are not included.
- Hardware signing, MPC, multisig, smart-account abstraction and an independent security audit are not included.
- Simulation and quotes do not guarantee final execution.
