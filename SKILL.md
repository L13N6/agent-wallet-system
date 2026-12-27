---
name: agent-wallet-system
description: Encrypted local wallet engine for EVM networks and Solana. Use for wallet generation, balances, native/token transfers, and Uniswap V2-compatible swaps. Signing and broadcasting require explicit user confirmation in the user's terminal.
---

# Agent Wallet System v2

## Operating model
- The agent may perform read-only public-address checks and prepare transaction previews.
- Passwords are entered by the user in their local terminal. Never request a password in chat, logs, prompts, shell arguments or environment variables.
- Every transaction preview states chain/network, wallet, destination, token, exact amount and estimated fees; swaps also show router, quote, minimum output and slippage.
- A state-changing operation is broadcast only after an exact typed confirmation in the local terminal.
- Never print private keys, recovery phrases, raw secret-key arrays or wallet-store contents during normal operations.

## Install
Node.js 22 or newer:

\`\`\`bash
npm install
npm run test:all
\`\`\`

Set \`AGENT_WALLET_STORE\` to change the default encrypted file path. The default remains \`~/.openclaw/skills/web3/wallets.enc\`.

## Wallet generation and recovery
\`\`\`bash
node generate.js <wallet-name>
node generate-solana.js <wallet-name>
node recovery.js <wallet-name>
\`\`\`

Recovery export requires the password and the exact phrase \`EXPORT RECOVERY\`; secrets are printed only in the local terminal. Keep recovery material offline.

## CLI commands
\`\`\`bash
node wallet-cli.js evm balance <wallet> [network]
node wallet-cli.js evm send-native <wallet> <network> <to> <amount>
node wallet-cli.js evm send-token <wallet> <network> <token> <to> <amount>
node wallet-cli.js evm swap <wallet> <network> <tokenIn> <amount> [router]

node wallet-cli.js solana balance <wallet> [network]
node wallet-cli.js solana send <wallet> <network> <to> <amount>
node wallet-cli.js solana send-token <wallet> <network> <mint> <to> <amount>
\`\`\`

## Library modules
- \`wallet-store.js\`: encrypted wallet persistence, migration, locking, hidden input prompt.
- \`evm.js\`: balance, contract preflight, native transfer, ERC-20 transfer.
- \`solana.js\`: SOL balance/transfer and classic SPL token transfer.
- \`uniswap-swap.js\`: V2-compatible swap helper.
- \`index.js\`: grouped module exports.

## Transaction controls
- EVM providers verify the chain ID before signing.
- EVM transfers estimate gas, check balances, and require an explicit local confirmation.
- Swap quote and minimum output appear before any approval or swap confirmation.
- Swap approvals are exact-amount only; a non-zero existing allowance is reset before a replacement approval.
- Default swap slippage is 100 bps (1%); accepted range is 1-1000 bps.
- Solana sends are simulated and require sufficient balance for transaction fees. Creating a new recipient ATA also checks rent.
- Amounts are parsed from decimal strings using integer arithmetic.

## Support boundaries
- The swap helper supports \`swapExactTokensForETH\` V2-compatible routers with wrapped-native output only.
- Solana SPL transfers support the classic SPL Token Program. Token-2022 extensions and transfer-hook mints are not supported yet.
- No hardware signing, MPC, multisig, smart-account abstraction, automated spending policy engine or independent audit is included.
- Simulation and quotes do not guarantee final execution.
