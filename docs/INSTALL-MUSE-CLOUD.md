# Muse.ai cloud installation and workspace setup

This guide installs Agent Wallet System inside the persistent workspace of your Muse cloud computer. **Muse wallet data must live inside the workspace**, not in `$HOME/.agent-wallet-system`.

Meta describes Muse as running on a dedicated cloud computer and its workspace/filesystem as part of the environment where the agent and its tools operate. Keep project files and the encrypted wallet data in that workspace. See [How We Built Safety Into Muse](https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse).

## Workspace locations

The helper script defaults to `$HOME/workspace`. If your Muse workspace uses a different absolute path, set `MUSE_WORKSPACE_DIR` to that actual workspace root for every helper invocation.

The repository must be cloned inside the workspace. The helper stores all persistent wallet data in:

```text
$MUSE_WORKSPACE_DIR/.agent-wallet-system/
  wallets.enc
  policy.json
  audit.log
```

This is a directory **inside the workspace**. It is deliberately separate from the repository checkout and from `$HOME/.agent-wallet-system`.

## Install in Muse

Run these commands in Muse's cloud terminal/shell:

```bash
cd "$HOME/workspace"
git clone https://github.com/L13N6/agent-wallet-system.git
cd "$HOME/workspace/agent-wallet-system"
npm ci
npm run test:all
```

If the workspace path is different, replace `$HOME/workspace` with that path. Do not clone the project into `/tmp`, `/root`, or a transient directory.

## Required first-run test wallet

Run the onboarding command through the Muse helper so the wallet store, policy and audit paths are all redirected into the workspace:

```bash
bash scripts/muse-cli.sh onboard-test-wallet muse-test-evm ethereum-sepolia
```

The helper sets:

```bash
AGENT_WALLET_STORE="$HOME/workspace/.agent-wallet-system/wallets.enc"
AGENT_WALLET_POLICY="$HOME/workspace/.agent-wallet-system/policy.json"
AGENT_WALLET_AUDIT_LOG="$HOME/workspace/.agent-wallet-system/audit.log"
```

The onboarding command asks for a wallet-store master password in a hidden prompt, confirms it, generates a fresh EVM test wallet, derives and verifies its address, and fetches the Sepolia portfolio for that exact address. It prints the address, chain ID, and portfolio balances but never prints the private key or recovery phrase. Use an interactive shell so the hidden password prompt can be completed securely. Do not put the master password in chat, command arguments, source files, or environment variables.

A fresh wallet will generally show a zero Sepolia ETH balance. That is expected until you fund it with Sepolia test ETH. Never use this onboarding wallet for mainnet funds.

## Re-check address and portfolio

Always use the Muse helper for later CLI commands too. This is important because `wallet-store.js`, the policy module and the audit module read their paths from environment variables when the Node.js process starts.

```bash
bash scripts/muse-cli.sh wallets address muse-test-evm
bash scripts/muse-cli.sh portfolio wallet muse-test-evm ethereum-sepolia
bash scripts/muse-cli.sh evm balance muse-test-evm ethereum-sepolia
```

Do not run `node wallet-cli.js ...` directly inside Muse unless you have set all three workspace environment variables in that same shell first. Otherwise the CLI will use its local default under `$HOME/.agent-wallet-system`.

## Custom workspace path

If Muse exposes the workspace at a different path, set the helper's workspace root explicitly:

```bash
MUSE_WORKSPACE_DIR="/absolute/path/to/your/muse/workspace" bash scripts/muse-cli.sh onboard-test-wallet muse-test-evm ethereum-sepolia
```

The helper verifies that the repository checkout is inside the selected workspace and refuses a symlinked wallet-data directory. It creates the wallet-data directory with owner-only permissions and forces all three persistence environment variables to remain inside the workspace.

## Muse Custom Connector

The workspace CLI installation and the hosted OpenAPI connector are two different deployment modes:

- **Workspace CLI mode:** Muse runs the repository's CLI in its own workspace. The helper ensures wallet, policy and audit files stay in that workspace.
- **Hosted API connector mode:** Muse calls a reachable HTTPS endpoint described by [the focused Muse OpenAPI specification](../openapi/muse-connector.yaml). This requires deploying the API backend separately with persistent storage and a trusted password provider. A local repository checkout in the Muse workspace does not automatically create a public HTTPS API endpoint.

For hosted API mode, install the connector using the OpenAPI file, store the API bearer credential in Muse's Secure Credentials Store, and request these tool classifications during review: intent creation as Write, intent status as Read, and execution as Sensitive Write. Verify Muse actually presents a per-use approval prompt for every transaction before enabling any funded wallet. Keep the wallet policy restrictive and test on Sepolia first. The backend's wallet-store path must also be configured inside the persistent workspace if that backend runs in the Muse workspace; if the API backend is deployed elsewhere, its encrypted wallet store must reside in that backend's persistent storage.

## Persistence and backups

The Muse helper stores application state in the workspace directory `.agent-wallet-system`; it never intentionally writes to `$HOME/.agent-wallet-system`. Back up the encrypted wallet file and the matching policy/audit files as one set. Recovery phrases and master passwords must be backed up separately using a trusted offline process. Do not store plaintext recovery phrases in the workspace or commit wallet data to Git.
