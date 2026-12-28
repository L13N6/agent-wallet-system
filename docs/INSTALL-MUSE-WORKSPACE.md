# Muse Assistant wallet integration

This guide is for the Muse Assistant at muse.ai and its cloud VM. It is not an installation guide for the local Muse Code CLI.

## Supported Muse wallet path: Bankr

Use the Bankr integration documented specifically for Muse:

- Muse setup guide: https://docs.bankr.bot/guides/connect-bankr-to-muse/
- Bankr skill: https://bankr.bot/skill.md
- Bankr API keys: https://bankr.bot/api-keys
- Bankr CLI: https://docs.bankr.bot/cli/
- Wallet API: https://docs.bankr.bot/wallet-api/overview/

Bankr account signup provisions an EVM wallet address across its supported EVM networks and a Solana wallet. Muse uses Bankr's CLI and Wallet API for balances, transfers, and swaps. This is a provider-managed wallet integration; it is not the Agent Wallet System local keystore running in Muse.

## Setup

1. Create a dedicated Bankr account for Muse at https://bankr.bot. Do not reuse the user's primary wallet account.
2. Create an API key at https://bankr.bot/api-keys.
3. Configure permissions according to the actual use:
   - Portfolio/read-only: enable only the necessary read access and keep Read-only enabled.
   - Transfers/swaps: Wallet API must be enabled and Read-only must be disabled. Agent API is only needed for natural-language Bankr agent prompts; typed Wallet API CLI commands do not require it.
   - Disable Token Launch access unless explicitly needed.
   - Use a recipient allowlist where practical, a stable-IP allowlist where available, and a small test balance.
4. Add the API key to Muse Secure Credentials Store as \`BANKR_API_KEY\`. Never paste it into chat or save it in a workspace file, skill file, CLI argument, or project configuration.
5. Install the custom skill from \`muse-skill/agent-wallet-system/\` or its ZIP.
6. Install Bankr CLI only if it is missing and the user has requested wallet setup:

\`\`\`bash
npm install -g @bankr/cli
bankr --version
bankr whoami
bankr wallet portfolio --json
\`\`\`

The \`bankr whoami\` and portfolio checks must pass before reporting the wallet as connected. If the account or credential is missing, report exactly what the user needs to configure. Do not perform headless account login that accepts Bankr terms without the user's explicit authorization.

## Supported wallet commands

Read wallet info and portfolio:

\`\`\`bash
bankr whoami
bankr wallet portfolio --json
\`\`\`

Quote swaps first:

\`\`\`bash
bankr wallet swap --from USDC --to ETH --amount 25 --chain base --quote-only
\`\`\`

Only execute after presenting the exact quote and receiving explicit user confirmation:

\`\`\`bash
bankr wallet swap --from USDC --to ETH --amount 25 --chain base
\`\`\`

Transfer tokens:

\`\`\`bash
bankr wallet transfer --to 0xRecipientAddress --amount 10 --token USDC --chain base
bankr wallet transfer --to 0xRecipientAddress --amount 0.001 --native --chain base
bankr wallet transfer --to SolanaRecipientAddress --amount 0.01 --native --chain solana
\`\`\`

Before every write, verify network, recipient, token/asset, exact amount, and available balance/fees. Present the full transaction summary and ask the user to confirm. Respect Sentinel approval prompts and provider key restrictions. Never blindly retry a transaction with an ambiguous broadcast outcome.

## Important distinction: private key and Muse Library

This Bankr-backed integration does **not** save the raw wallet private key or Agent Wallet System \`wallets.enc\` file in \`~/workspace/AGENT-WALLET-SYSTEM/\`. The wallet is provisioned and operated by Bankr. Muse Secure Credentials Store holds the Bankr API key; that API key is not the wallet private key.

Muse Library may contain this skill, public wallet addresses, and non-secret project files. A self-managed encrypted keystore is a different custody model and uses the repository's local-agent profile rather than the Bankr provider path.

## Other Agent Wallet System integration paths

The repository also provides a self-managed local-agent MCP profile and a remote transaction-intent API. The local profile requires Node.js, stdio MCP, a controlling terminal for password entry, and the relevant wallet-action permissions. Check those capabilities in the active Muse runtime and test the integration directly. The remote API is a separate software-signer deployment and is not TEE/MPC custody.
## Source references

- https://docs.bankr.bot/guides/connect-bankr-to-muse/
- https://docs.bankr.bot/security/developer-api/
- https://docs.bankr.bot/wallet-api/overview/
- https://docs.bankr.bot/cli/
- https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
