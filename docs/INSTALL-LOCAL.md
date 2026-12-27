# Local installation and first-run onboarding

This guide installs Agent Wallet System on your own computer. It keeps local wallet data in the default encrypted store under `~/.agent-wallet-system/` unless you set custom paths.

## Requirements

- Node.js 22 or newer.
- Git.
- npm (included with Node.js).

Check the versions:

```bash
node --version
npm --version
git --version
```

## Install

Linux and macOS:

```bash
git clone https://github.com/L13N6/agent-wallet-system.git
cd agent-wallet-system
npm ci
npm run test:all
```

Windows PowerShell:

```powershell
git clone https://github.com/L13N6/agent-wallet-system.git
Set-Location agent-wallet-system
npm ci
npm run test:all
```

## Required first-run test wallet

Every fresh installation should create a dedicated EVM test wallet and verify its public address and portfolio on Ethereum Sepolia.

```bash
npm run onboard:test-wallet -- test-evm ethereum-sepolia
```

On Windows PowerShell, run the same npm command:

```powershell
npm run onboard:test-wallet -- test-evm ethereum-sepolia
```

The onboarding command:

1. Requests a wallet-store master password through a hidden terminal prompt and asks you to repeat it. Use at least 12 characters.
2. Generates a new EVM wallet named `test-evm` and encrypts its private key and recovery phrase in the wallet store.
3. Derives the public address again from the encrypted wallet record and verifies it matches the generated address.
4. Reads the wallet portfolio on Ethereum Sepolia only, then verifies the portfolio address matches the wallet address.
5. Prints the address, chain ID and native-asset portfolio. No private key, password or recovery phrase is printed.

Choose another wallet name or supported EVM network by replacing the two arguments. Wallet names cannot overwrite existing entries; choose a new name for a new test wallet.

## Verify address and portfolio again

```bash
node wallet-cli.js wallets address test-evm
node wallet-cli.js portfolio wallet test-evm ethereum-sepolia
node wallet-cli.js evm balance test-evm ethereum-sepolia
```

Each command requests the wallet-store master password through a hidden prompt. A new wallet will normally show a zero Sepolia ETH balance until you fund it with testnet ETH. Do not send mainnet funds to this testing wallet.

## Data locations

Default local paths:

| Data | Default location |
|---|---|
| Encrypted wallet store | `~/.agent-wallet-system/wallets.enc` |
| Wallet spending policy | `~/.agent-wallet-system/policy.json` |
| Audit log | `~/.agent-wallet-system/audit.log` |

You can move the data by setting `AGENT_WALLET_STORE`, `AGENT_WALLET_POLICY` and `AGENT_WALLET_AUDIT_LOG` before starting each Node.js process. Keep the containing directory private and back it up securely.

## Next steps

- Review [the cloud-agent integration](cloud-agent-integration.md) before enabling cloud transactions.
- Keep wallet policy restrictive and use Sepolia while testing.
- Back up recovery material offline from a trusted local terminal. Never paste seed phrases or private keys into an AI conversation.
