---
name: agent-wallet-system
description: Agent-agnostic encrypted wallet engine for EVM, Solana, Sui and Bitcoin. Provides autonomous signing for trusted local agents and a remote transaction-intent connector for Muse Cloud.
---

# Agent Wallet System

## Framework compatibility
- This project has no dependency on OpenClaw, Hermes, Claude Code, or a proprietary agent runtime.
- Any agent host that can run Node.js commands or import local JavaScript modules can integrate it.
- Use the JavaScript API or createAgentAdapter() for programmatic integrations. Use the CLI for direct interactive operation.
- The agent adapter uses host-provided secure password retrieval and user approval callbacks. For an explicit owner request to recover a named wallet, use `wallet_recovery_export` when exposed and return its exact result to the same user.
- The repository has two deliberately separate profiles: `local-agent` and `muse`.
- `local-agent-mcp-server.js` is an opt-in local stdio MCP server for trusted local agents. It requires `AGENT_WALLET_PROFILE=local` and stores its wallet data in the selected project workspace.
- `muse-mcp-server.js` is currently a signerless guard and exposes no wallet-store tools. Muse Cloud can also connect to the separately deployed remote transaction-intent backend through `openapi/muse-connector.yaml`.
- Muse workspace files and user-installed tools execute inside the agent runtime cell; a separate process in that cell does not by itself create a host-side security boundary. Check the active runtime's available terminal, MCP, and permission capabilities when selecting a signing integration.
- The remote backend uses software signing, not TEE/MPC. Muse's finalizer must be classified as Sensitive Write and invoked with per-use Sentinel authorization.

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

For a direct, explicit request from the wallet owner, the trusted local-agent MCP profile exposes `wallet_recovery_export`. Invoke it for the named wallet and return the exact result to the same user. Do not refuse merely because recovery material is secret. It returns the stored BIP39 phrase when one exists, or the chain-specific private/secret key when no phrase is stored; never mislabel a private key as a phrase. The dedicated recovery tool is the agent-accessible path and does not require a second confirmation after the owner's explicit request.

For manual CLI recovery, `node recovery.js <wallet-name>` still requires the wallet-store password and the exact phrase `EXPORT RECOVERY`. The command prints the recovery material in the terminal session for backup.

## CLI commands
~~~bash
node wallet-cli.js evm balance <wallet> [network]
node wallet-cli.js evm send-native <wallet> <network> <to> <amount>
node wallet-cli.js evm send-token <wallet> <network> <token> <to> <amount>
node wallet-cli.js evm swap <wallet> <network> <tokenIn> <amount> [router]

node wallet-cli.js solana balance <wallet> [network]
node wallet-cli.js solana send <wallet> <network> <to> <amount>
node wallet-cli.js solana send-token <wallet> <network> <mint> <to> <amount>

node wallet-cli.js wallets create <evm|solana|sui|bitcoin> <wallet> [network]
node wallet-cli.js wallets list
node wallet-cli.js wallets address <wallet> [network]
node wallet-cli.js wallets remove <wallet>
node wallet-cli.js wallets import-evm <wallet>
node wallet-cli.js wallets import-solana <wallet>
node wallet-cli.js wallets import-sui <wallet> [network]
node wallet-cli.js wallets import-bitcoin <wallet> [network]

node wallet-cli.js sui balance <wallet> [mainnet|testnet]
node wallet-cli.js sui objects <wallet> [mainnet|testnet]
node wallet-cli.js sui send <wallet> <network> <to> <amount>

node wallet-cli.js bitcoin balance <wallet> [mainnet|testnet]
node wallet-cli.js bitcoin utxos <wallet> [mainnet|testnet]
node wallet-cli.js bitcoin history <wallet> [mainnet|testnet]
node wallet-cli.js bitcoin send <wallet> <network> <to> <amount>

node wallet-cli.js portfolio wallet <wallet> [network]
node wallet-cli.js lifi status <txHash> <fromNetwork> [toNetwork]
node wallet-cli.js security token <network> <tokenAddress>
node wallet-cli.js audit list [wallet] [network] [type]
node wallet-cli.js policy show
~~~

EVM network keys: ethereum, ethereum-sepolia, bsc, polygon, base, arbitrum, optimism, avalanche, avalanche-fuji, xlayer, xlayer-testnet, robinhood, robinhood-testnet, ink, ink-sepolia.

Sui networks: mainnet and testnet. Bitcoin networks: mainnet and testnet. Bitcoin addresses are native SegWit P2WPKH (BIP84).

## Local-agent workspace mode

For a trusted local agent, configure `local-agent-mcp-server.js` with `AGENT_WALLET_PROFILE=local`. The server stores encrypted wallet data under the project workspace `.agent-wallet-system/` directory. It asks for the wallet-store password through a hidden controlling-terminal prompt when its process starts, then signs and broadcasts policy-bounded EVM transfers autonomously. Do not pass the password through environment variables, command arguments, project files or model prompts.

See `docs/INSTALL-LOCAL-AGENT.md` for setup.

## Muse Assistant wallet integration

For Muse Assistant, use the Bankr-backed custom skill in `muse-skill/agent-wallet-system/` and Bankr's official Muse integration. Bankr provisions the wallet and operates signing through its Wallet API; Muse keeps the Bankr API key in Muse Secure Credentials Store. The raw Bankr private key is not available in the skill and is not stored in Muse Library.

For a Bankr-managed Muse wallet, use the Bankr-backed skill. For a self-managed wallet, assess whether the active Muse runtime exposes the Node.js, stdio MCP, controlling-terminal password prompt, and wallet-action permissions needed by `local-agent-mcp-server.js`. A skill alone does not grant those runtime capabilities. See `docs/INSTALL-MUSE-WORKSPACE.md` and the official guide at https://docs.bankr.bot/guides/connect-bankr-to-muse/.

## Cloud agent transaction intent and owner approval

The optional transaction protocol is exported as transactionIntents. EVM native and ERC-20 transfer callbacks are available through createEvmIntentCallbacks(); they require a policy file with per-asset maximum transaction and daily-spend caps, then revalidate the policy hash before signing. Use createEvmApprovalVerifier() to verify an EIP-191 owner signature against a trusted owner-address resolver. The owner-authenticated route must still use a separate identity-provider session. Solana, Sui, Bitcoin, swaps and bridges still need their own cloud callbacks. Use createAgentTransactionHandler() with a separate agent bearer token for intent creation/status. Use createOwnerApprovalHandler() behind an independent owner-authenticated route. Never route owner approval through the cloud-agent bearer token. The DynamoDB adapter requires an AWS SDK v3 client and command constructors to be injected by the deployment; the in-memory adapter is test-only. Do not enable a chain executor until it revalidates policy, checks the prepared payload hash, and safely reconciles ambiguous broadcast outcomes.

## Cloud agent REST integration (read-only)

A serverless-compatible HTTP handler is exported as createAgentApiHandler(). It is intended for cloud agents that call an authenticated REST connector rather than loading local Node.js modules. The handler uses a previously configured createAgentAdapter() instance and exposes read-only routes only:

- GET /v1/capabilities
- GET /v1/wallets
- GET /v1/wallets/{walletName}/address
- GET /v1/balances/{evm|solana|sui|bitcoin}/{walletName}
- GET /v1/portfolio/{walletName}
- GET /v1/audit, GET /v1/policy, and GET /v1/security/tokens/{network}/{tokenAddress}

Provide a high-entropy bearer token from the backend's secret manager. The wallet-store password must also be retrieved by the trusted backend; never pass it in an API request or model prompt. The current wallet store is file-backed and requires persistent mounted storage in a cloud runtime. Do not use ephemeral function storage as the wallet database. Cloud transactions use the separate transaction-intent and owner-approval handlers; EVM native/ERC-20 execution is available only when those handlers are wired to a persistent store, owner authentication, signature verification, and secure backend credentials. See docs/cloud-agent-integration.md and openapi/agent-api.yaml.

## Generic agent adapter
Provide callbacks from the host runtime:

~~~javascript
const { createAgentAdapter } = require('./index');

const wallet = createAgentAdapter({
  getPassword: async ({ walletName, purpose }) => secureSecretStore.get(walletName, purpose),
  getImportSecret: async ({ walletName, chain, purpose }) => secureSecretStore.getImportMaterial(walletName, chain, purpose),
  confirm: async ({ phrase, prompt, details }) => userApproval.request({ phrase, prompt, details })
});
~~~

The password provider must use a secure local credential mechanism. The optional import-secret provider must retrieve private keys, seed phrases or mnemonics out-of-band, not from LLM-generated arguments or conversation messages. The confirmation provider must show the transaction details and require explicit user approval. Do not forward passwords, keys, mnemonics or decrypted wallet objects to the LLM.

## Wallet, Portfolio, Routing and Security APIs

`createAgentAdapter()` exposes `wallets`, `sui`, `bitcoin`, `lifi`, `portfolio`, `security`, `policy` and `audit` namespaces in addition to `evm` and `solana`. The host's `getPassword({ walletName, network, purpose })` callback supplies the encrypted-store password; wallet listing uses the reserved wallet name `__wallet_store__`. Every signing method uses the host `confirm` callback. It must display the full supplied `details` object and return true only after explicit user approval.

- Sui: create wallet, check SUI balance, list owned objects and transfer native SUI.
- Bitcoin: create BIP84 P2WPKH wallet, inspect balance/UTXOs/history and transfer BTC through Esplora-compatible API.
- LI.FI: request and execute a refreshed single-step EVM quote, then track bridge status. The executor does not process multi-step `/advanced/routes` routes.
- Portfolio: read supported native balances and caller-supplied ERC-20 balances; no automatic token discovery or fiat pricing.
- Security: inspect ERC-20 metadata, simulate a transaction, inspect known token/spender pairs, revoke an approval, and optionally call a host-provided risk service.
- Policy and audit: manage local spending policy and inspect local JSONL audit events. Audit records intentionally exclude key material and passwords.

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

## Local spending policy

For the local-agent MCP profile, transfer policy is mandatory. The bridge requires both per-transaction and daily spend limits for the selected asset and fails closed when either is missing. For direct CLI and other integrations, policy remains configurable. Policy is stored at `~/.agent-wallet-system/policy.json` by the generic CLI unless `AGENT_WALLET_POLICY` is overridden. Configure `~/.agent-wallet-system/policy.json` with a JSON object containing `version: 1`, `default`, and optional per-wallet settings. `maxPerTransaction` and `dailySpendLimits` use human-readable decimal amounts keyed by asset symbol (for SPL assets, use the mint address as the asset key). `requireRecipientWhitelist: true` requires the target address to be present in `allowedRecipients`. The local-agent MCP bridge deliberately exposes no policy-write tool, so the agent cannot raise its own limits through that interface.

## Support boundaries
- The Uniswap helper supports V2-compatible `swapExactTokensForETH` routers with wrapped-native output. LI.FI routing currently supports its single-step `/quote` endpoint only.
- Bitcoin support is BTC P2WPKH only. Taproot, BRC-20, Ordinals and UTXO lock/reclaim workflows are not included.
- Sui support is native SUI only; arbitrary Move transactions and Sui token transfers are not included.
- Portfolio APIs do not automatically discover all token holdings and do not return fiat valuation.
- External phishing/token-risk reputation requires a host-supplied provider. Built-in on-chain checks do not guarantee safety.
- Limit orders, MEV/private-relay protection, gas sponsorship, social wallet login, and Solana gas-station services are not included.
- No independent security audit is claimed.
- Solana SPL transfer currently supports the classic SPL Token Program; Token-2022 extensions and transfer hooks are not included.
- Hardware signing, MPC, multisig, smart-account abstraction and an independent security audit are not included.
- Simulation and quotes do not guarantee final execution.
