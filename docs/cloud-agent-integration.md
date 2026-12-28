# Cloud agent integration

Agent Wallet System is a custom skill installed at `/workspace/custom-skill/Agent-Wallet-System`. The repository root is the skill root; its code, dependencies, wallet store, audit log, and configuration remain inside that directory.

The default runtime files are `wallets.enc` and `audit.log` directly inside the skill root. For headless execution, inject `AGENT_WALLET_PASSWORD` through the runtime's secure credential provider.

## Wallet authorization

Every wallet-changing operation uses the current user's explicit `approve` or `decline` reply. Present the exact wallet, chain, network, recipient/contract, asset, amount, expected output, and estimated network fee before requesting the decision. After `approve`, execute that exact operation. After `decline`, perform no state change.

This is the only user-authorization gate. Do not add spending caps, daily limits, recipient/router allowlists, additional confirmation phrases, or profile restrictions.

## Muse workspace MCP

Muse can load `muse-mcp-server.js` from the installed skill directory. `local-agent-mcp-server.js` exposes the same wallet tool set. Both use the same skill-root encrypted wallet store and audit log.

## Remote transaction API

The repository also includes a separate remote transaction-intent API. That API is an optional deployment model for services that provide their own persistent storage, runtime credentials, network access, and agent connector. Its service files are not an alternate location for the Muse custom-skill files or wallet store.
