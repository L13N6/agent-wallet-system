# Agent Wallet System (EVM + Solana)

A high-security, automated wallet management and decentralized finance (DeFi) integration framework for AI agents. It provides encrypted wallet storage, multi-chain EVM operations, Solana support, contract interaction, and a Uniswap V2-compatible swap engine through a framework-neutral JavaScript API and CLI.

The project is not tied to OpenClaw or any single agent runtime. Any agent that can execute local Node.js commands or import JavaScript modules can integrate with it. A host can use the generic agent adapter to connect its own secure secret provider and user-approval interface.

## Key Features

- **Encrypted Wallet Storage**: AES-256-GCM encrypted wallet store with versioned format, legacy-store reading, atomic writes, process locking, symlink checks, and restricted local permissions.
- **Multi-Chain EVM Support**: Ethereum, Ethereum Sepolia, BNB Smart Chain, Polygon, Base, Arbitrum, Optimism, Robinhood Chain, and Ink, including supported testnets.
- **Solana Support**: Native SOL transfers and classic SPL Token transfers using Solana's current web3.js v3-compatible token client.
- **Native and Token Transfers**: EVM native-asset and ERC-20 transfers with exact decimal parsing, gas estimation, balance checks, and explicit approval.
- **Autonomous DeFi Integration**: Uniswap V2-compatible swap execution with quote preview, minimum-output protection, bounded slippage, and exact-amount token approvals.
- **Custom Contract Interaction**: Build and simulate contract calls and execute read-only contract methods across supported EVM networks.
- **Agent-Agnostic Integration**: Import the JavaScript API, use the CLI, or create an adapter using secure credential and approval callbacks. No framework-specific runtime dependency is required.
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

Ethereum Sepolia is an Ethereum testnet; Sepolia ETH has no mainnet value and should be used for development and test deployments. Its public RPC may be rate-limited, so use a dedicated provider for sustained testing. Robinhood Chain's public RPC endpoints are rate-limited; use a dedicated provider endpoint for sustained or production workloads. Ink lists primary and secondary public RPC providers in its official network documentation.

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
| wallet-cli.js | Interactive command-line interface for EVM and Solana operations. |
| generate.js / generate-solana.js | EVM and Solana wallet generation. |
| recovery.js | Explicitly confirmed recovery-material export for offline backup. |
| index.js | CommonJS entry point for all modules. |

## Requirements

- Node.js 22 or newer.
- Dependencies are pinned in package.json.

~~~bash
npm install
npm run test:all
~~~

## Wallet Storage

The default encrypted store is portable across agent frameworks:

~~~text
~/.agent-wallet-system/wallets.enc
~~~

Set AGENT_WALLET_STORE to use a different location. To continue using a wallet store created by the earlier OpenClaw-specific version, point this variable to the existing file before running the v2 tools:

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

The recovery command requires the wallet password and the exact phrase EXPORT RECOVERY before displaying any secret material. Run it only in a trusted local terminal and never paste recovery material into an agent conversation.

## Usage

### EVM balance and transfers

~~~bash
node wallet-cli.js evm balance treasury-evm ethereum-sepolia
node wallet-cli.js evm balance treasury-evm base
node wallet-cli.js evm send-native treasury-evm robinhood 0xRecipient... 0.01
node wallet-cli.js evm send-token treasury-evm ink 0xToken... 0xRecipient... 25.5
~~~

The same EVM operations are available on Ethereum, Ethereum Sepolia, BNB Smart Chain, Polygon, Base, Arbitrum, Optimism, Robinhood Chain, Ink, and the configured testnets. The provider verifies the network's chain ID before signing. RPC overrides are available through ETHEREUM_RPC_URL, ETHEREUM_SEPOLIA_RPC_URL, BSC_RPC_URL, POLYGON_RPC_URL, BASE_RPC_URL, ARBITRUM_RPC_URL, OPTIMISM_RPC_URL, ROBINHOOD_RPC_URL, ROBINHOOD_TESTNET_RPC_URL, INK_RPC_URL and INK_SEPOLIA_RPC_URL.

### Uniswap V2-compatible token swap

~~~bash
node wallet-cli.js evm swap treasury-evm base 0xInputToken... 10.25
~~~

The swap helper implements swapExactTokensForETH and requires the output token to be the configured wrapped-native token for that chain. The Base router default is retained from the original project. Other networks require an explicit, trusted V2-compatible router address.

The expected quote and minimum output are displayed before approval. If an existing allowance needs resetting, the reset requires a separate confirmation. New approvals are limited to the exact input amount. Swap execution requires another explicit confirmation.

Default slippage is 100 bps (1%). The accepted range is 1-1000 bps (0.01%-10%). The helper does not provide MEV or sandwich-attack protection and does not validate whether an arbitrary router or token contract is economically safe.

### Solana transfers

~~~bash
node wallet-cli.js solana balance treasury-sol devnet
node wallet-cli.js solana send treasury-sol devnet RecipientBase58... 0.05
node wallet-cli.js solana send-token treasury-sol devnet MintBase58... RecipientBase58... 12.5
~~~

Solana transfers are simulated and checked for network fees. Creating a new recipient associated token account also checks the required rent. This release supports the classic SPL Token Program; Token-2022 extensions and transfer-hook mints are not yet supported.

## Integrating with AI Agents

The package exposes a plain JavaScript API and does not depend on an agent SDK. Agents can import index.js directly or use createAgentAdapter() to connect a host's secure credential provider and user-approval interface.

~~~javascript
const { createAgentAdapter } = require('./index');

const wallet = createAgentAdapter({
  // Implement this with the agent host's secure local secret manager.
  // Never return the password to the language model or conversation history.
  getPassword: async ({ walletName, purpose }) => secureSecretStore.get(walletName, purpose),

  // Display the exact action prompt to the user and return true only on approval.
  confirm: async ({ phrase, prompt, details }) => userApproval.request({ phrase, prompt, details })
});

const balance = await wallet.evm.getBalance('treasury-evm', 'robinhood');
// await wallet.evm.transferNative('treasury-evm', '0xRecipient...', '0.01', 'ink');
~~~

The adapter is framework-neutral. Connect the callbacks to the host's trusted secret-entry and approval mechanisms. If a host cannot securely provide those callbacks, use the interactive CLI directly. This repository does not currently ship a standalone MCP server or a vendor-specific plugin.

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
- Swap support is limited to the V2-compatible swapExactTokensForETH route with wrapped-native output.

## License

MIT.
