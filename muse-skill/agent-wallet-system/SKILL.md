---
name: agent-wallet-system
description: Use Agent Wallet System in Muse with the officially documented Bankr wallet integration. Helps connect a wallet provider, inspect balances, and prepare or perform permitted transfers and swaps. Use when the user asks to create or use a wallet, check assets, transfer tokens, or swap crypto.
---

# Agent Wallet System — Muse Assistant Skill

Version: 0.2.0

## What this skill does

This skill gives Muse a usable wallet workflow through **Bankr's documented Muse integration**. Bankr provisions and operates the wallet; Muse uses the Bankr CLI and Wallet API. The Agent Wallet System repository remains the independent multi-chain wallet-engine project and source of wallet policy, security, and chain-support guidance.

This is not a local private-key signer. Installing this skill does not itself create an account, provision a wallet, authorize transactions, or install the Bankr CLI.

## Muse wallet provider

For wallet actions in Muse, use Bankr's official Muse integration. First read and follow the full official Bankr skill at https://bankr.bot/skill.md, including its referenced files; do not copy only the entry-point SKILL.md because its references are part of the operating instructions. Keep the Bankr skill installed separately from this Agent Wallet System skill.

Official integration references:

- Muse connection guide: https://docs.bankr.bot/guides/connect-bankr-to-muse/
- Bankr skill: https://bankr.bot/skill.md
- Bankr API key page: https://bankr.bot/api-keys
- Bankr CLI guide: https://docs.bankr.bot/cli/
- Bankr Wallet API: https://docs.bankr.bot/wallet-api/overview/

Do not use \`local-agent-mcp-server.js\`, \`wallet-cli.js\`, \`generate.js\`, \`generate-solana.js\`, or the legacy Agent Wallet System remote software-signer connector in Muse. Do not attempt to rename or repackage those signers to get around a Muse restriction.

## First-time setup

When the user asks to create or connect a wallet:

1. Read and follow the complete official Bankr skill at https://bankr.bot/skill.md, including its references folder. Then check whether the Bankr CLI is available with \`bankr --version\` and whether a credential is already connected with \`bankr whoami\`. Do not ask the user to paste a key into chat.
2. If no Bankr account exists, explain that signing up at https://bankr.bot provisions the Bankr wallet (EVM address across supported EVM chains and a Solana wallet). The user should create a dedicated account for Muse, separate from their primary wallet.
3. The user creates an API key at https://bankr.bot/api-keys. For read-only portfolio use, a read-only key is sufficient. For transfers or swaps, the key must have Wallet API enabled and read-write access. Agent API is only needed for natural-language Bankr agent prompts; typed Wallet API CLI commands do not require it.
4. Ask the user to add the key through Muse's Secure Credentials Store under the exact name \`BANKR_API_KEY\`. Never ask them to paste it into chat or save it in a workspace file, shell history, project config, or skill file.
5. For a transaction-capable key, recommend disabling Token Launch access, setting a recipient allowlist where practical, and funding the dedicated wallet with only a small test balance. Do not silently widen any key permissions.
6. Verify the integration with \`bankr whoami\` and \`bankr wallet portfolio --json\`. Report the returned public addresses and whether read/write capability is available. Do not claim wallet setup succeeded until those checks pass.
7. If the CLI is missing and the user has requested setup, install it with \`npm install -g @bankr/cli\`, then verify with \`bankr --version\`. Do not run login flows that accept terms or create credentials on the user's behalf without the user's explicit authorization.

Bankr's own signup provisions the wallet; there is no local \`generate.js\` step in this Muse provider flow. If no Bankr account or API key is connected, explain exactly what is missing and stop rather than pretending a wallet was generated.

## Wallet operations

Read-only checks:

~~~bash
bankr whoami
bankr wallet portfolio --json
bankr wallet portfolio --chain base --json
~~~

Quote a swap without executing:

~~~bash
bankr wallet swap --from USDC --to ETH --amount 25 --chain base --quote-only
~~~

After presenting the quote, estimated fees, slippage/minimum output, network, and exact amount, execute only after the user explicitly confirms the swap:

~~~bash
bankr wallet swap --from USDC --to ETH --amount 25 --chain base
~~~

Transfer an ERC-20 token:

~~~bash
bankr wallet transfer --to 0xRecipientAddress --amount 10 --token USDC --chain base
~~~

Transfer a native asset:

~~~bash
bankr wallet transfer --to 0xRecipientAddress --amount 0.001 --native --chain base
~~~

Solana native transfer:

~~~bash
bankr wallet transfer --to SolanaRecipientAddress --amount 0.01 --native --chain solana
~~~

Before every transfer, verify the chain, token/asset, recipient, and exact amount. Present the complete transaction details and obtain the user's explicit confirmation before invoking a state-changing command. Respect any Sentinel approval prompt; never try to suppress, automate, or bypass it. If a recipient allowlist rejects the address, stop and explain the provider restriction.

Do not use arbitrary raw transaction submission, typed-data signing, or message signing unless the user explicitly requests that exact operation and the provider's current API permissions allow it. Prefer typed transfer/swap operations because the provider can validate their recipients and transaction parameters.

## Critical custody and storage distinction

This Bankr-backed Muse workflow **does not place a raw private key or Agent Wallet System \`wallets.enc\` file in \`~/workspace/AGENT-WALLET-SYSTEM/\`**. The wallet is provisioned and operated by Bankr. Muse's Secure Credentials Store holds the Bankr API key; the API key is not the wallet's private key.

The user may keep this skill, public wallet addresses, transaction records, and non-secret project files in Muse Library. Do not claim that the private key is visible, exportable, or stored in Muse Library. If the user specifically requires a self-managed encrypted private-key file in the workspace, explain that this is a different signing/custody design and is not enabled by this Muse skill. Do not try to implement it by running the Agent Wallet System local signer in Muse.

## Security and failure handling

- Never request or display private keys, seed phrases, wallet passwords, or API keys in chat.
- Use a dedicated Bankr account and API key for Muse, not the user's primary wallet/account.
- Prefer the smallest practical balance and narrow permissions.
- Prefer recipient allowlists for predictable transfers. Explain that allowlists can disable some actions that cannot validate a known recipient.
- Ask before all transfers and swaps; quote first for swaps.
- If Bankr returns an authorization, limit, MFA, recipient, or policy error, report the exact restriction and stop. Do not switch to another signer as a workaround.
- If a request times out after a write may have been submitted, check provider job/transaction status before retrying. Never blindly send a duplicate transfer.
- Never claim a transaction succeeded without a transaction hash or verifiable provider result.

## Relationship to the Agent Wallet System repository

Source: https://github.com/L13N6/agent-wallet-system

The repository includes its own encrypted keystore and chain libraries. Those modules are available for trusted local-agent environments and independent deployments, but their existence does not grant Muse permission to use their signers. Bankr is the provider integration for the Muse skill's wallet operations.

Before describing implementation details, inspect the current repository source and tests. Distinguish clearly between:

- Agent Wallet System library capabilities;
- Bankr provider capabilities exposed to Muse;
- capabilities actually configured and verified in the user's Muse session.

Suggested triggers:
- "Use Agent Wallet System"
- "Create/connect a wallet"
- "Check my wallet balance"
- "Send tokens"
- "Quote a swap"
- "Review a wallet transaction"
