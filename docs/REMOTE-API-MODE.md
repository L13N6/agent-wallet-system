# Remote API Mode

## Purpose

Remote API Mode exposes Agent Wallet System to an agent runtime over HTTPS. The remote service owns the encrypted wallet store, while the agent submits transaction requests and receives transaction summaries and results.

The cloud agent's skill and related working files remain in its active project workspace. The remote service stores its wallet files in the workspace or mounted project data directory selected for that deployment. Do not use a home-directory path for the custom skill or tell a cloud agent to use one.

## Components

- agent-api.js: read-only wallet, balance, portfolio, audit, and token inspection routes.
- transaction-api.js: transaction intent preparation and execution routes.
- transaction-intents.js: user approve/decline decision handling, transaction summary integrity, idempotency, and ambiguous-broadcast status.
- agent-adapter.js: credential retrieval and EVM transaction callbacks.
- remote-api.js: framework-neutral HTTP router.

## Authorization

For each wallet-changing action, show the exact prepared transaction summary to the user and wait for the exact reply approve or decline. Approve continues with that exact payload; decline performs no execution.

The API does not apply spending caps, daily caps, recipient allowlists, or wallet allowlists as action authorization gates. The deployment supplies the current user's approve/decline decision to the transaction-intent service.

## Workspace and credentials

Keep the installed custom skill in the agent's active project workspace. The default encrypted wallet store path is .agent-wallet-system/wallets.enc beneath the project. Set AGENT_WALLET_WORKSPACE_DIR or AGENT_WALLET_STORE to a directory within the deployment's project workspace or mounted project data directory.

For cloud/headless operation, retrieve the wallet-store password from the deployment's credential provider and inject it into the wallet process. The credential must remain in runtime credential storage and must not be written to the skill source.

## Current implementation scope

Remote transaction-intent execution currently implements EVM native-asset and ERC-20 transfers. Read adapters support EVM, Solana, Sui, and Bitcoin. Remote Solana, Sui, Bitcoin execution, swaps, and bridges require corresponding remote execution callbacks. The repository includes reusable handlers and contracts, not hosted infrastructure.
