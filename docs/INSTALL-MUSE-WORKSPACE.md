# Muse custom-skill workspace integration

Install the repository as the Muse custom skill at:

`/workspace/custom-skill/Agent-Wallet-System`

This folder is the project root. All skill files, source code, Node dependencies, encrypted wallet data, audit records, and runtime configuration belong inside it.

## Install

Place the repository at that exact location and run from the directory:

```bash
cd /workspace/custom-skill/Agent-Wallet-System
npm ci
npm run test:all
```

The wallet engine stores runtime data directly in the skill root:

```text
/workspace/custom-skill/Agent-Wallet-System/
  wallets.enc
  audit.log
```

The MCP entry points are `muse-mcp-server.js` and `local-agent-mcp-server.js`. Both expose the Agent Wallet System tool set and use the same skill-root wallet data.

For headless execution, supply `AGENT_WALLET_PASSWORD` through the runtime's secure credential injection.

## User approval

Every state-changing operation uses exactly the current user's `approve` or `decline` decision. Present the wallet, chain, recipient/contract, asset, amount, expected output, and fee, then wait for the explicit reply. `approve` executes the presented action; `decline` performs no state change.

This is the only authorization gate. Do not add spending caps, daily limits, recipient/router allowlists, extra confirmation phrases, or profile-specific prohibitions.

## Bankr provider option

Bankr is an optional provider-managed wallet integration. It remains a separate provider path and is not required by the self-managed Agent Wallet System wallet engine.
