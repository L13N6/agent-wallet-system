# Agent Wallet System (EVM + Solana)

A high-security, agent-agnostic wallet engine for EVM, Solana, Sui, and Bitcoin. It provides encrypted key storage, native/token transfers, contract interaction, quote-first swaps, bridge routing, wallet policies, audit logs, portfolio reads, and security inspection through a framework-neutral JavaScript API and CLI.

The project is not tied to OpenClaw or any single agent runtime. Any agent that can execute local Node.js commands or import JavaScript modules can integrate with it. A host can use the generic agent adapter to connect its own secure secret provider and user-approval interface.

## Key Features

- **Encrypted Wallet Storage**: AES-256-GCM encrypted wallet store with versioned format, legacy-store reading, atomic writes, process locking, symlink checks, and restricted local permissions.
- **Multi-Chain EVM Support**: Ethereum, Ethereum Sepolia, BNB Smart Chain, Polygon, Base, Arbitrum, Optimism, Avalanche/Fuji, X Layer/X Layer Testnet, Robinhood Chain, and Ink, including supported testnets.
- **Additional Wallet Families**: Native SUI wallets and Bitcoin native-SegWit (BIP84 P2WPKH) wallets for mainnet and testnet.
- **Swap and Bridge Routing**: LI.FI quote, execution, and status integration for executable single-step EVM routes, plus the existing Uniswap V2-compatible swap module.
- **Wallet Controls**: Create, list, import, address lookup, delete, local spending policy with recipient allowlists, per-transaction caps, daily limits, and a JSONL audit trail that excludes keys and passwords.
- **Portfolio and Inspection**: Native-asset and user-specified ERC-20 balances, token metadata checks, transaction simulation, approval inspection/revocation, and DApp reputation-provider hooks.
- **Solana Support**: Native SOL transfers and classic SPL Token transfers using Solana's current web3.js v3-compatible token client.
- **Native and Token Transfers**: EVM native-asset and ERC-20 transfers with exact decimal parsing, gas estimation, balance checks, and CLI confirmation or local-agent policy enforcement.
- **Autonomous DeFi Integration**: Uniswap V2-compatible swap execution with quote preview, minimum-output protection, bounded slippage, and exact-amount token approvals.
- **Custom Contract Interaction**: Build and simulate contract calls and execute read-only contract methods across supported EVM networks.
- **Agent-Agnostic Integration**: Import the JavaScript API, use the CLI, or create an adapter using secure credential and approval callbacks. No framework-specific runtime dependency is required.
- **Local-agent autonomous wallet**: An opt-in stdio MCP server lets a trusted local agent create and operate its own encrypted workspace wallet, then sign and broadcast policy-bounded EVM transfers without a user's browser-wallet signature.
- **Optional Bankr provider example**: The repository contains a Bankr-backed Muse skill example, but Bankr is not the Agent Wallet System core and is not required by the wallet engine. It does not provide a self-managed Agent Wallet System keystore.
- **Optional remote software signer**: Existing OpenAPI transaction-intent components can run on a separate backend, but a remote software signer is not automatically TEE/MPC custody.
- **Recovery and Portability**: Configurable wallet-store path, EVM/Solana wallet generation, and explicitly confirmed offline recovery export.

## Supported Networks

### EVM Networks

| Network | Chain ID | Native Gas Token | Default RPC |
|---|---:|---|---|
| Ethereum | 1 | ETH | https://eth.llamarpc.com |
| Ethereum Sepolia | 11155111 | ETH | https://ethereum-sepolia-rpc.publicnode.com |
| BNB Smart Chain | 56 | BNB | https://bsc-dataseed.binance.org |
| Polygon | 137 | POL | https://polygon-rpc.com |
| Base | 8453 | ETH | https://mainnet.base.org |
| Arbitrum One | 42161 | ETH | https://arb1.arbitrum.io/rpc |
| Optimism | 10 | ETH | https://mainnet.optimism.io |
| Robinhood Chain | 4663 | ETH | https://rpc.mainnet.chain.robinhood.com |
| Robinhood Chain Testnet | 46630 | ETH | https://rpc.testnet.chain.robinhood.com |
| Ink | 57073 | ETH | https://rpc-gel.inkonchain.com |
| Ink Sepolia | 763373 | ETH | https://rpc-gel-sepolia.inkonchain.com |
| Avalanche C-Chain | 43114 | AVAX | https://api.avax.network/ext/bc/C/rpc |
| Avalanche Fuji | 43113 | AVAX | https://api.avax-test.network/ext/bc/C/rpc |
| X Layer | 196 | OKB | https://rpc.xlayer.tech |
| X Layer Testnet | 1952 | OKB | https://testrpc.xlayer.tech/terigon |

Ethereum Sepolia is an Ethereum testnet; Sepolia ETH has no mainnet value and should be used for development and test deployments. Its public RPC may be rate-limited, so use a dedicated provider for sustained testing. Robinhood Chain's public RPC endpoints are rate-limited; use a dedicated provider endpoint for sustained or production workloads. Ink lists primary and secondary public RPC providers in its official network documentation.

### Sui Networks

| Network | Native Asset | Default RPC |
|---|---|---|
| Sui Mainnet | SUI | https://fullnode.mainnet.sui.io:443 |
| Sui Testnet | SUI | https://fullnode.testnet.sui.io:443 |

The Sui module validates the network identifier before reading balances or submitting a transaction. Current support includes native SUI balance, owned-object listing, and native SUI transfer. Custom Move calls and arbitrary Sui token transfers are not included.

### Bitcoin Networks

| Network | Address Type | Explorer API |
|---|---|---|
| Bitcoin Mainnet | BIP84 native SegWit P2WPKH (`bc1`) | https://mempool.space/api |
| Bitcoin Testnet | BIP84 native SegWit P2WPKH (`tb1`) | https://mempool.space/testnet/api |

Bitcoin support includes encrypted wallet creation, address derivation, balance, UTXO listing, address transaction history, and BTC transfer. Transfers select UTXOs, estimate fees, enforce a configurable absolute and proportional fee cap (default: 50,000 sats and 10% of the send amount), require confirmation, and broadcast through Esplora-compatible APIs.

### Solana Networks

| Network | Cluster | Default RPC |
|---|---|---|
| Solana Mainnet | mainnet-beta | https://api.mainnet-beta.solana.com |
| Solana Devnet | devnet | https://api.devnet.solana.com |
| Solana Testnet | testnet | https://api.testnet.solana.com |

## Core Components

| File | Description |
|---|---|
| wallet-store.js | AES-256-GCM encryption, legacy format compatibility, atomic persistence, process locking, permissions, and wallet lookup. |
| evm.js | EVM providers, chain-ID validation, native/ERC-20 balances and transfers, contract simulation, and read-only contract calls. |
| solana.js | Solana wallet loading, SOL balances and transfers, plus classic SPL Token transfers. |
| uniswap-swap.js | Quote-first Uniswap V2-compatible swap engine with exact approvals and slippage protection. |
| agent-adapter.js | Framework-neutral bridge for agent-hosted secret retrieval and user confirmation callbacks. |
| local-agent-mcp-server.js | Opt-in local-agent stdio MCP server for workspace wallet bootstrap, EVM reads/transfers, owner-requested recovery export, mandatory policy and audit access. |
| muse-mcp-server.js | Signerless Muse guard; exposes no wallet tools and has no wallet-store dependency. |
| agent-api.js | Serverless-compatible, bearer-authenticated read-only HTTP handler for cloud agents. |
| remote-api.js | Framework-neutral HTTP router that composes read, transaction-intent, and optional owner-approval handlers. |
| wallet-cli.js | Interactive command-line interface for EVM and Solana operations. |
| generate.js / generate-solana.js | EVM and Solana wallet generation. |
| recovery.js | Explicitly confirmed recovery-material export for offline backup. |
| index.js | CommonJS entry point for all modules. |

## Agent profiles

The `local-agent` profile is for a trusted local agent. Configure [local-agent-mcp-server.js](local-agent-mcp-server.js) with `AGENT_WALLET_PROFILE=local`; it owns an encrypted workspace wallet and signs/broadcasts EVM native/ERC-20 transfers under mandatory spending limits. See [docs/INSTALL-LOCAL-AGENT.md](docs/INSTALL-LOCAL-AGENT.md).

The Muse skill folder is an optional Bankr-specific provider example, not the Agent Wallet System core. The repository also includes a self-managed local-agent MCP profile and a provider-agnostic remote API. Muse's ability to use custom wallet actions depends on the capabilities and permissions exposed by the active account/runtime. An earlier assessment reported a restriction on custom stored-balance wallet execution for the account tested at that time; treat that as an account-specific observation, not as a project instruction to avoid testing an available integration. See [docs/INSTALL-MUSE-CLOUD.md](docs/INSTALL-MUSE-CLOUD.md) and [docs/REMOTE-API-MODE.md](docs/REMOTE-API-MODE.md).

## Remote API Mode

Remote API Mode composes the existing read-only API and transaction-intent engine behind one framework-neutral HTTP router. Read operations, intent creation/status, and transaction execution use separate credentials. The remote backend retains the encrypted keystore and performs signing; the agent never receives private key material.

The current remote write path supports EVM native and ERC-20 transfers with immutable intents, idempotency, policy revalidation, and a separate execution capability token. Remote signing is a software-signer deployment, not TEE/MPC. Other chain-family writes, swaps, and bridges require separate remote execution adapters.

See [docs/REMOTE-API-MODE.md](docs/REMOTE-API-MODE.md) for the architecture and deployment requirements. The Muse OpenAPI contract is a legacy reference only; the currently assessed Muse account reported custom wallet execution as excluded.

## Transaction intents and owner approval

A separate transaction-intent protocol is available for cloud deployments. The agent credential can create an intent and read its status, but cannot approve it. A separate owner-authenticated handler accepts approval or decline decisions with a cryptographic proof verified by a trusted backend callback. Approval is bound to the exact prepared-payload hash, a one-time nonce, the owner identity, decision, and expiry. The wallet policy must be revalidated after approval and immediately before the injected executor is called.

The protocol requires an atomic persistent store. A DynamoDB store adapter is included and uses conditional writes/transactions for idempotency and one-time status transitions. The in-memory store is only for tests. The repository includes policy-bound EVM native-asset and ERC-20 prepare/execute callbacks through `createEvmIntentCallbacks()`; they require an explicit wallet policy with both `maxPerTransaction` and `dailySpendLimits` entries for the selected asset, then revalidate its hash before signing. EVM owner approval can be verified with `createEvmApprovalVerifier()`, which checks an EIP-191 message signature against an owner-address resolver. The default read-only REST handler remains separate from the transaction-intent and owner-approval handlers. Solana, Sui, Bitcoin, EVM swaps and LI.FI bridges still require separate cloud execution adapters.

See [docs/cloud-agent-integration.md](docs/cloud-agent-integration.md).

## Installation guides

- [Muse Assistant custom-skill package](muse-skill/agent-wallet-system/) (Bankr-backed wallet operations through the documented Muse integration).

- [Install locally and create a test EVM wallet](docs/INSTALL-LOCAL.md).
- [Install the autonomous local-agent workspace wallet](docs/INSTALL-LOCAL-AGENT.md).
- [Muse Cloud workspace and Bankr wallet integration](docs/INSTALL-MUSE-WORKSPACE.md).
- [Remote software-signer deployment requirements](docs/INSTALL-MUSE-CLOUD.md). This is not a TEE/MPC implementation.

## Requirements

- Node.js 22 or newer.
- Dependencies are pinned in package.json.

~~~bash
npm ci
npm run test:all
~~~

## Wallet Storage

The generic CLI default encrypted store is portable across agent frameworks:

~~~text
~/.agent-wallet-system/wallets.enc
~~~

The local-agent MCP profile stores wallet files under the project-local `.agent-wallet-system/` directory. In Muse, the Bankr provider operates the active wallet and `BANKR_API_KEY` belongs in Muse Secure Credentials Store. This integration does not place a raw private key or active `wallets.enc` file in Muse Library. For the generic CLI, set AGENT_WALLET_STORE to use a different location. To continue using a wallet store created by the earlier OpenClaw-specific version, point this variable to the existing file before running the v2 tools:

~~~bash
export AGENT_WALLET_STORE="$HOME/.openclaw/skills/web3/wallets.enc"
~~~

On PowerShell:

~~~powershell
$env:AGENT_WALLET_STORE = "$HOME/.openclaw/skills/web3/wallets.enc"
~~~

The wallet file uses AES-256-GCM with scrypt key derivation. Existing legacy-format files remain readable. New writes use the versioned v2 envelope. Keep a separate offline backup before changing wallet-store paths.

Generate an EVM wallet:

~~~bash
node generate.js treasury-evm
~~~

For a fresh installation, run the required first-run test wallet onboarding. It creates an EVM wallet, verifies its public address, and reads its portfolio on Ethereum Sepolia:

~~~bash
npm run onboard:test-wallet -- test-evm ethereum-sepolia
~~~

Generate a Solana wallet:

~~~bash
node generate-solana.js treasury-sol
~~~

Wallet passwords are entered through a hidden local terminal prompt and are never passed as command-line arguments.

Export recovery material for offline backup:

~~~bash
node recovery.js treasury-evm
node recovery.js treasury-sol
~~~

The manual recovery command requires the wallet password and the exact phrase EXPORT RECOVERY. The local-agent MCP profile also exposes `wallet_recovery_export`; on an explicit request from the wallet owner, the agent can invoke it and return the exact recovery result to that same user.

## Usage

### EVM balance and transfers

~~~bash
node wallet-cli.js evm balance treasury-evm ethereum-sepolia
node wallet-cli.js evm balance treasury-evm base
node wallet-cli.js evm send-native treasury-evm robinhood 0xRecipient... 0.01
node wallet-cli.js evm send-token treasury-evm ink 0xToken... 0xRecipient... 25.5

node wallet-cli.js wallets create sui treasury-sui mainnet
node wallet-cli.js sui balance treasury-sui mainnet
node wallet-cli.js sui send treasury-sui mainnet 0xRecipient... 0.1

node wallet-cli.js wallets create bitcoin treasury-btc mainnet
node wallet-cli.js wallets import-bitcoin imported-btc mainnet
node wallet-cli.js bitcoin balance treasury-btc mainnet
node wallet-cli.js bitcoin send treasury-btc mainnet bc1Recipient... 0.001
~~~

The same EVM operations are available on all EVM networks listed above. The provider verifies the network's chain ID before signing. RPC overrides are available through ETHEREUM_RPC_URL, ETHEREUM_SEPOLIA_RPC_URL, BSC_RPC_URL, POLYGON_RPC_URL, BASE_RPC_URL, ARBITRUM_RPC_URL, OPTIMISM_RPC_URL, AVALANCHE_RPC_URL, AVALANCHE_FUJI_RPC_URL, XLAYER_RPC_URL, XLAYER_TESTNET_RPC_URL, ROBINHOOD_RPC_URL, ROBINHOOD_TESTNET_RPC_URL, INK_RPC_URL and INK_SEPOLIA_RPC_URL.

### Uniswap V2-compatible token swap

~~~bash
node wallet-cli.js evm swap treasury-evm base 0xInputToken... 10.25
~~~

The swap helper implements swapExactTokensForETH and requires the output token to be the configured wrapped-native token for that chain. The Base router default is retained from the original project. Other networks require an explicit, trusted V2-compatible router address.

The expected quote and minimum output are displayed before approval. Only the built-in Base router or routers explicitly configured in AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS are accepted; custom routers are rejected by default. The environment variable must contain a JSON object keyed by network, for example {"ethereum":["0xYourReviewedRouterAddress"]}. If an existing allowance needs resetting, the reset requires a separate confirmation. New approvals are limited to the exact input amount. Swap execution requires another explicit confirmation. If execution is cancelled or fails before the swap broadcast attempt, the helper attempts to revoke the newly created allowance; the error reports a safety warning if revocation cannot be completed.

Default slippage is 100 bps (1%). The accepted range is 1-1000 bps (0.01%-10%). The helper does not provide MEV or sandwich-attack protection and does not independently audit the code or economic safety of allowlisted routers or token contracts.

### Solana transfers

~~~bash
node wallet-cli.js solana balance treasury-sol devnet
node wallet-cli.js solana send treasury-sol devnet RecipientBase58... 0.05
node wallet-cli.js solana send-token treasury-sol devnet MintBase58... RecipientBase58... 12.5
~~~

Solana operations verify the RPC's genesis hash against the selected mainnet/devnet/testnet cluster before reading balances or signing, then simulate transfers and check network fees. Creating a new recipient associated token account also checks the required rent. This release supports the classic SPL Token Program; Token-2022 extensions and transfer-hook mints are not yet supported.

## Integrating with AI Agents

The package exposes a plain JavaScript API and does not depend on an agent SDK. Agents can import index.js directly or use createAgentAdapter() to connect a host's secure credential provider and user-approval interface.

~~~javascript
const { createAgentAdapter } = require('./index');

const wallet = createAgentAdapter({
  // Optional: obtain import material out-of-band from a host-controlled vault or secret UI.
  // Retrieve import material through the host-controlled secure credential provider or local secret-entry flow.
  getImportSecret: async ({ walletName, chain, purpose }) => secureSecretStore.getImportMaterial(walletName, chain, purpose),

  // Implement this with the agent host's secure local secret manager.
  getPassword: async () => secureSecretStore.get('agent-wallet-system-master'),

  // Display the exact action prompt to the user and return true only on approval.
  confirm: async ({ phrase, prompt, details }) => userApproval.request({ phrase, prompt, details })
});

const balance = await wallet.evm.getBalance('treasury-evm', 'robinhood');
// await wallet.evm.transferNative('treasury-evm', '0xRecipient...', '0.01', 'ink');
~~~

The adapter is framework-neutral. `getImportSecret` is optional and should retrieve import material out-of-band from a secure host vault or local secret prompt. The encrypted wallet file is one shared store protected by one master password, not one password per wallet name; `getPassword` must return that same store password for every wallet operation (including wallet listing). Connect callbacks to the host's trusted secret-entry and approval mechanisms. A standalone local-agent MCP server is included for trusted local runtimes; it is intentionally separate from the signerless Muse profile.

## LI.FI Swap and Bridge Routing

The `lifi` module exposes `getQuote`, `executeQuote`, and `getStatus`. It uses LI.FI's REST API and can work without an API key at the provider's public rate limits; set `LIFI_API_KEY` to use a provisioned key. The executor refreshes quotes before signing, checks sender/network fields, applies recipient allowlists to the final LI.FI beneficiary using destination-network policy (not the source router), simulates the source-chain transaction, uses exact token allowances, displays the native transaction value separately from gas, and asks for explicit approval. The current executor accepts the `/quote` single-step transaction response only. Complex `/advanced/routes` flows requiring multiple transactions are not implemented. A successful source-chain receipt does not mean the destination leg has completed; poll `getStatus` until settlement is reported.

## Portfolio, Security, Policy, and Audit

The portfolio module reads native balances for EVM, Solana, Sui, and Bitcoin wallets. EVM ERC-20 balances require the caller to supply token contract addresses; automatic token discovery and fiat valuation are not included. The security module provides basic ERC-20 metadata/ownership/paused checks, EVM transaction simulation, explicit token/spender allowance inspection, approval revocation, and an optional DApp/token risk-provider callback. Without a risk provider, URL/token reputation remains unverified; these checks are not a security audit or proof that a contract is safe.

Spending policy is optional and stored at `~/.agent-wallet-system/policy.json` (override with `AGENT_WALLET_POLICY`). Example:

~~~json
{
  "version": 1,
  "default": {
    "requireRecipientWhitelist": false,
    "maxPerTransaction": { "ETH": "0.5", "BTC": "0.01", "SUI": "10" },
    "dailySpendLimits": { "ETH": "1", "BTC": "0.05", "SUI": "20" }
  },
  "wallets": {}
}
~~~

Policy amounts use human-readable decimal units. A recipient allowlist is enforced when `requireRecipientWhitelist` is true. Wallet-specific settings can be placed under `wallets.<walletName>`; network-specific overrides can be placed under `wallets.<walletName>.networks.<networkKey>`. Daily spend limits reserve spend atomically across local processes before an operation proceeds. Immediately before broadcasting, the transaction must claim that reservation under the same cross-process lock; a reservation can be claimed only once and must still be within its 30-minute lifetime. If a user takes longer than 30 minutes to approve, the broadcast is rejected and must be restarted so the spending limit can be checked again. A claimed reservation remains counted against that UTC day's limit even if the RPC response, transaction receipt, or audit broadcast record is unavailable; this intentionally fails closed after an ambiguous broadcast and may require manual reconciliation or a policy adjustment. Unclaimed reservations expire after 30 minutes. If the policy lock cannot be acquired, the operation fails closed. Audit events are appended to `~/.agent-wallet-system/audit.log` (override with `AGENT_WALLET_AUDIT_LOG`) and omit private keys, mnemonics, and passwords.

LI.FI execution separately validates the source-chain transaction target against the published LI.FI Diamond deployment and validates `estimate.approvalAddress` against either that LI.FI Diamond or the canonical Uniswap Permit2 contract. The LI.FI `Permit2Proxy` is not an ERC-20 allowance spender and is deliberately not accepted as one. Newly created exact allowances are revoked after a successful route when any amount remains, or when execution is cancelled/fails before source-chain broadcast; an ambiguous broadcast state is reported without racing a possibly pending transaction. The current deployment allowlist covers Ethereum, Ethereum Sepolia, BNB Chain, Polygon, Base, Arbitrum, Optimism, Avalanche, X Layer, Ink, and Robinhood Chain. Other configured EVM networks are rejected for LI.FI execution until their contracts are reviewed and added to the deployment registry.

## Security Protocol

- Private keys and mnemonics are encrypted at rest and never printed during ordinary wallet operations.
- Passwords are not accepted through process arguments or environment variables.
- POSIX wallet directories/files use owner-only permissions; writes are atomic and serialized.
- Wallet names are validated, existing entries cannot be overwritten, and symbolic-link paths are rejected.
- EVM providers verify chain IDs and check balances and estimated gas before broadcasting.
- Contract calls are simulated before transaction data is returned.
- Swaps show a quote and minimum output before approval or execution and use exact-amount allowances.
- Solana transfers are simulated before signing and check network fee/rent requirements.
- A simulation or quote is not a guarantee of successful execution. RPC responses and on-chain state can change before inclusion.

## Limitations

- This project has not undergone an independent security audit. Use isolated wallets with limited balances.
- Hardware-wallet signing, MPC, multisig, smart-account abstraction, automated spending policies, and Token-2022 SPL transfer support are not included.
- The built-in Uniswap helper is limited to V2-compatible `swapExactTokensForETH` with wrapped-native output. LI.FI supports only single-step quotes in this release; multi-step routes and limit orders are not implemented.
- Bitcoin support is native BTC P2WPKH only; Taproot, BRC-20, Ordinals, UTXO locking/reclaim, hardware signing, and multisig are not included.
- Sui support currently covers native SUI transfers and owned-object reads; arbitrary Move calls and Sui token transfers are not included.
- Portfolio reads do not discover every token automatically and do not provide fiat prices.
- DApp/token threat-intelligence scans require a caller-supplied risk provider. The built-in checks are limited on-chain heuristics and transaction simulation.
- Gas sponsorship, MEV/private-relay protection, social wallet login, Solana gas station, and automated limit-order execution are not included.

## License

MIT.

## Supply-chain Security

CI pins GitHub Actions to full commit SHAs from verified releases and uses Node.js 24-compatible action runtimes. Checkout credentials are not persisted into the workspace, and the workflow token has read-only contents permission.

Dependencies are installed from the committed lockfile with `npm ci --ignore-scripts`. The lockfile policy requires every package to use an HTTPS tarball from the public npm registry, include a SHA-512 integrity hash, and have no install lifecycle script. Any future dependency that needs a different source, missing integrity metadata, or an install script must receive an explicit security review and a corresponding policy change.

CI runs a complete npm vulnerability audit and `npm audit signatures` to verify npm registry signatures and published provenance attestations. These checks improve package integrity and traceability but do not prove that package source code is benign or eliminate all supply-chain risk.

Dependabot checks npm dependencies and GitHub Actions weekly and opens update pull requests. Review dependency changes and the associated release/source history before merging them.
