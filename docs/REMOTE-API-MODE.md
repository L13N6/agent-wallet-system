# Remote API Mode

## Purpose

Remote API Mode exposes Agent Wallet System to an agent runtime over HTTPS. The cloud service owns the encrypted wallet store while the agent submits transaction requests and receives transaction summaries and results.

The Muse custom skill itself remains at `/workspace/custom-skill/Agent-Wallet-System`. Its code, dependencies, and workspace files remain inside that directory. A separately deployed remote signer uses the working directory configured for that service.

## Components

- `agent-api.js`: wallet, balance, portfolio, audit, and token inspection routes.
- `transaction-api.js`: transaction intent preparation and execution routes.
- `transaction-intents.js`: user approve/decline decision handling, transaction summary integrity, idempotency, and broadcast status.
- `agent-adapter.js`: credential retrieval and transaction callbacks.
- `remote-api.js`: framework-neutral HTTP router.

## Authorization

For each wallet-changing action, show the exact prepared transaction summary to the user and wait for the exact reply `approve` or `decline`. `approve` executes that exact prepared action; `decline` performs no execution.

The user's approve/decline decision is the only action-authorization gate. Do not add spending caps, daily caps, recipient/router allowlists, or additional confirmation phrases.

## Service credentials and data

The remote service deployment supplies its own credentials and persistent service workspace. That workspace is separate from the Muse custom-skill workspace and does not change the required skill location at `/workspace/custom-skill/Agent-Wallet-System`.

## Current implementation scope

Remote transaction-intent execution currently implements EVM native-asset and ERC-20 transfers. Read adapters support EVM, Solana, Sui, and Bitcoin. Remote Solana, Sui, Bitcoin execution, swaps, and bridges require corresponding remote execution callbacks. The repository includes reusable handlers and contracts, not hosted infrastructure.
