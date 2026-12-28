# Muse cloud custom-skill integration

The Muse custom skill is the repository root installed at `/workspace/custom-skill/Agent-Wallet-System`.

Keep the entire skill and its runtime files within that folder:

```text
/workspace/custom-skill/Agent-Wallet-System/
  SKILL.md
  local-agent-mcp-server.js
  muse-mcp-server.js
  package.json
  package-lock.json
  wallets.enc
  audit.log
  node_modules/
```

Run `npm ci` in this folder to install the pinned dependencies. For a headless runtime, inject `AGENT_WALLET_PASSWORD` through the platform's runtime credential mechanism.

## Approval

Every state-changing wallet action uses the current user's exact `approve` or `decline` reply. Present the exact transaction details and wait for that decision. `approve` executes the presented operation; `decline` performs no state change.

No separate spending limit, daily limit, address/router allowlist, profile block, or additional confirmation phrase is an authorization gate.

## MCP server

Muse can load `muse-mcp-server.js` from this skill directory. It exposes the same workspace wallet operations as `local-agent-mcp-server.js`.

The separate remote transaction-intent API remains an optional deployment model. Its service-side storage belongs to the service deployment workspace; it is not the storage path for the Muse custom skill.
