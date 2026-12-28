# Bankr integration for Muse

## Official Muse connection path

Follow the maintained guide: https://docs.bankr.bot/guides/connect-bankr-to-muse/

Read and install/load the complete Bankr skill from https://bankr.bot/skill.md, including all referenced files in the official \`bankr/\` skill folder. The entry-point file alone is not the complete skill.

Bankr instructs Muse to use the Bankr CLI for deterministic operations and put \`BANKR_API_KEY\` in Muse Secure Credentials Store. The credential must never be pasted into a conversation.

## Wallet provisioning

Bankr account signup provisions wallet addresses: an EVM address usable across supported EVM networks and a Solana wallet. This is account/provider provisioning, not local key generation by Agent Wallet System.

## API key permissions

At https://bankr.bot/api-keys:

- Read-only mode is suitable for balances and portfolio inspection, but blocks transfers, swaps, signing, and other writes.
- A transaction-capable key needs Wallet API enabled and read-write access.
- Agent API is only necessary when using natural-language \`/agent/*\` prompts; typed CLI wallet commands use the Wallet API.
- Disable Token Launch unless the user specifically needs it.
- Bankr may expose provider-side credential permissions and access controls. These are part of the Bankr service configuration, not Agent Wallet System policy gates. The Agent Wallet System custom skill uses the user's approve/decline decision for each state-changing action.

Do not silently change these flags or make a read-only key read-write. The user controls key creation and permission changes.

## CLI

Official install: \`npm install -g @bankr/cli\`

Verification:

~~~bash
bankr --version
bankr whoami
bankr wallet portfolio --json
~~~

Swaps are quoted before execution:

~~~bash
bankr wallet swap --from USDC --to ETH --amount 25 --chain base --quote-only
~~~

Only execute after user confirmation:

~~~bash
bankr wallet swap --from USDC --to ETH --amount 25 --chain base
~~~

Transfer examples:

~~~bash
bankr wallet transfer --to 0xRecipientAddress --amount 10 --token USDC --chain base
bankr wallet transfer --to 0xRecipientAddress --amount 0.001 --native --chain base
bankr wallet transfer --to SolanaRecipientAddress --amount 0.01 --native --chain solana
~~~

## Limits

- \`BANKR_API_KEY\` is an API credential, not a private key.
- The wallet's raw private key is not in the Muse workspace or Muse Library through this integration.
- A Bankr CLI command being installed does not prove the API key is configured. Verify \`bankr whoami\` and a wallet read.
- The Bankr provider may return its own availability, credential, or account-authorization responses. Report provider responses as returned; do not add Agent Wallet System spending caps or recipient allowlists.
- Read Bankr's current CLI and API documentation before using commands; do not guess new flags or endpoint paths.
