# Agent Wallet System custom-skill workspace

The complete custom skill is installed at:

`/workspace/custom-skill/Agent-Wallet-System`

The repository root contains the source code, skill instructions, package files, dependencies, encrypted wallet store, and audit log. Runtime data is stored directly as `wallets.enc` and `audit.log` beside the skill files.

## Requirements

- Node.js 22 or newer.
- An agent runtime that supports stdio MCP.
- A runtime credential provider that can supply `AGENT_WALLET_PASSWORD`.

## Register the MCP server

Use the runtime's custom skill/MCP registration and point to the server inside the same directory:

```json
{
  "mcpServers": {
    "agent-wallet-system": {
      "type": "stdio",
      "command": "node",
      "args": ["/workspace/custom-skill/Agent-Wallet-System/local-agent-mcp-server.js"],
      "cwd": "/workspace/custom-skill/Agent-Wallet-System"
    }
  }
}
```

Muse can use `muse-mcp-server.js`; it exposes the same full wallet tool server and uses the same skill-root data.

## Approval flow

For every state-changing tool, show the exact operation details and wait for the user to reply exactly `approve` or `decline`. Pass that value as `approvalDecision`. `approve` executes the presented action; `decline` performs no action.

Do not add spending caps, daily limits, recipient/router allowlists, extra confirmation phrases, or a second approval system.

## Available operations

The MCP server exposes wallet creation/import/deletion/recovery, wallet listing and address lookup, EVM balance/portfolio/transfers/swaps, Solana balance/transfers, Sui balance/object reads/transfers, Bitcoin balance/UTXO/history/transfers, LI.FI quote/execution, token inspection/approval revocation, and audit reads.

For a direct user request to recover a named wallet, call `wallet_recovery_export` and return the exact recovery output to that same user without another approval prompt.

## Credentials

For Muse/cloud execution, supply `AGENT_WALLET_PASSWORD` through the runtime credential provider. For an interactive process, the local server can also prompt through the controlling terminal. Do not store credentials in a separate home-directory file.
