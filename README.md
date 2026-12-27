# Agent Wallet System v2.0.0

Encrypted wallet engine and agent-facing transaction toolkit for EVM networks and Solana.

## Upgrade highlights

- Versioned AES-256-GCM wallet storage with backward-compatible reads of the previous encrypted-store format.
- Atomic writes, owner-only POSIX permissions, symlink checks, a process lock, wallet-name validation and no-overwrite protection.
- Configurable encrypted-store path through \`AGENT_WALLET_STORE\`.
- EVM chain-ID verification, native and ERC-20 transfers, gas estimates, balance checks and read-only contract simulation.
- Swap quote and minimum-output preview before approval or swap confirmation; exact-amount token approvals; bounded slippage with a 1% default.
- Solana native SOL and classic SPL token transfers with simulation, fee/rent checks and exact typed confirmation.
- Solana SDK updated to web3.js v3 and the compatible \`@solana-program/token\` client.
- Interactive CLI, explicit recovery export, automated tests and GitHub Actions CI.

## Requirements

- Node.js 22 or newer.
- Dependencies are pinned in \`package.json\`.

\`\`\`bash
npm install
npm run test:all
\`\`\`

## Wallet store

The default location remains compatible with the previous OpenClaw installation:

\`\`\`text
~/.openclaw/skills/web3/wallets.enc
\`\`\`

Set \`AGENT_WALLET_STORE\` to use another path. The store uses AES-256-GCM with scrypt key derivation. The original store format remains readable and is upgraded to the new format when a wallet is next saved. The password must be at least 12 characters when creating or saving a wallet.

Generate wallets:

\`\`\`bash
node generate.js treasury-evm
node generate-solana.js treasury-sol
\`\`\`

To show recovery material after entering the password and the explicit export phrase:

\`\`\`bash
node recovery.js treasury-evm
node recovery.js treasury-sol
\`\`\`

The recovery command intentionally prints secret material only after the user types \`EXPORT RECOVERY\`. Run it only in a trusted local terminal and store the recovery material offline.

## CLI

Read EVM balance:

\`\`\`bash
node wallet-cli.js evm balance treasury-evm base
\`\`\`

Send native asset or ERC-20:

\`\`\`bash
node wallet-cli.js evm send-native treasury-evm base 0xRecipient... 0.01
node wallet-cli.js evm send-token treasury-evm base 0xToken... 25.5
\`\`\`

Swap using a V2-compatible router:

\`\`\`bash
node wallet-cli.js evm swap treasury-evm base 0xInputToken... 10.25
\`\`\`

Read Solana balance or send SOL/SPL:

\`\`\`bash
node wallet-cli.js solana balance treasury-sol devnet
node wallet-cli.js solana send treasury-sol devnet RecipientBase58... 0.05
node wallet-cli.js solana send-token treasury-sol devnet MintBase58... RecipientBase58... 12.5
\`\`\`

Passwords are prompted locally and hidden; never pass them as command-line arguments or environment variables.

## EVM networks

Supported networks: Ethereum, BNB Smart Chain, Polygon, Base, Arbitrum One and Optimism. The provider checks the returned chain ID before signing. RPC URLs can be overridden with \`ETHEREUM_RPC_URL\`, \`BSC_RPC_URL\`, \`POLYGON_RPC_URL\`, \`BASE_RPC_URL\`, \`ARBITRUM_RPC_URL\`, and \`OPTIMISM_RPC_URL\`.

## Swaps

\`uniswap-swap.js\` implements the V2-compatible \`swapExactTokensForETH\` route. The helper supports wrapped-native output only. The Base router default from the previous project is retained; other chains require an explicit verified router. Input token address is always explicit.

The quote, minimum output, slippage, wallet, router and estimated gas are shown before approvals. An approval, if needed, is limited to the exact input amount and requires a separate \`APPROVE\` confirmation. Swap execution requires a separate \`SWAP\` confirmation.

Default slippage is 100 bps (1%). The accepted range is 1-1000 bps (0.01%-10%). This helper does not protect against MEV, sandwich attacks, or malicious token/router contracts.

## Solana

The Solana side uses \`@solana/web3.js\` v3 with \`@solana-program/token\`. It supports SOL transfers and classic SPL Token transfers. Token-2022 extensions and transfer-hook mints are not supported by this version. RPC URLs can be overridden with \`SOLANA_MAINNET_RPC_URL\`, \`SOLANA_DEVNET_RPC_URL\`, and \`SOLANA_TESTNET_RPC_URL\`.

## Security model and limitations

- Private keys and recovery data are encrypted at rest and are not printed during ordinary wallet generation or transfer operations.
- A dedicated recovery command requires explicit confirmation before displaying secret material.
- Atomic store writes, a lock file, symlink checks, wallet-name validation, and owner-only POSIX permissions reduce common local file risks.
- Transaction amounts use decimal strings and integer arithmetic.
- EVM chain IDs, contract bytecode, balances and gas estimates are checked before signing.
- Solana transactions are simulated and fee/rent balances checked before signing.
- A simulation or quote is not a guarantee of execution success; RPC responses and on-chain state can change.
- The project has not undergone an independent security audit. Use isolated wallets with limited balances.

## License

MIT.
