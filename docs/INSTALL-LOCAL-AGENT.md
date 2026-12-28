# Workspace agent wallet

This profile runs as a custom skill in the active agent project workspace. The wallet engine stores its files in .agent-wallet-system/ under that workspace.

## Workspace layout

~~~text
<active-project-workspace>/
  agent-wallet-system/
  .agent-wallet-system/
    wallets.enc
    audit.log
    policy.json
~~~

The default path is relative to the installed project. Set AGENT_WALLET_WORKSPACE_DIR to the active project workspace when the runtime's current working directory is elsewhere. No home-directory path is used for the custom skill or its default wallet store.

## Requirements

- Node.js 22 or newer.
- An agent runtime that supports MCP over stdio.
- A workspace credential provider that can inject AGENT_WALLET_PASSWORD for headless execution, or an interactive terminal for password entry.

## Register the MCP server

Use the runtime's normal custom skill/MCP registration and point it to the file inside the active project workspace:

~~~json
{
  "mcpServers": {
    "agent-wallet-system": {
      "type": "stdio",
      "command": "node",
      "args": ["./local-agent-mcp-server.js"],
      "cwd": "<active-project-workspace>/agent-wallet-system",
      "env": {
        "AGENT_WALLET_WORKSPACE_DIR": "<active-project-workspace>"
      }
    }
  }
}
~~~

The same full wallet tool server is exposed by muse-mcp-server.js for Muse integration. Both use the active project workspace.

## Approval flow

For every state-changing tool, first show the user the complete action details. Wait for the user to reply exactly approve or decline. Then set the tool's approvalDecision to that exact value. A decline returns without executing the action.

This applies to wallet creation/import/deletion, transfers, swaps, bridge execution, token approval/revocation, and other wallet writes. Spending caps, daily limits, recipient allowlists, router allowlists, and extra confirmation phrases are not used as authorization gates.

## Available MCP operations

The MCP server exposes workspace wallet creation/import/deletion/recovery, wallet listing and address lookup, EVM balance/portfolio/transfers/swaps, Solana balance/transfers, Sui balance/object reads/transfers, Bitcoin balance/UTXO/history/transfers, LI.FI quote/execution, token inspection/approval revocation, and audit reads.

For a direct owner request to recover a named wallet, call wallet_recovery_export and return the exact recovery output to that same user.

## Password setup

For a cloud/headless agent, configure AGENT_WALLET_PASSWORD through the runtime's secure credential injection. For an interactive local process, the server can prompt through the controlling terminal. The wallet store is encrypted and is stored inside the active workspace.
