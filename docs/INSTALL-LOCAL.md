# Install Agent Wallet System in a project workspace

Agent Wallet System is a custom skill. Install it inside the active project workspace used by the local or cloud agent runtime. The skill and its default wallet files stay within that project workspace.

## Requirements

- Node.js 22 or newer.
- Git and npm.
- An agent runtime with Node.js execution. MCP tools are available through stdio MCP.

## Install

Clone the repository into the current project workspace:

~~~bash
git clone https://github.com/L13N6/agent-wallet-system.git
cd agent-wallet-system
npm ci
npm run test:all
~~~

## Workspace data

The default wallet and supporting files are stored in the project workspace:

~~~text
<active-project-workspace>/
  agent-wallet-system/
  .agent-wallet-system/
    wallets.enc
    audit.log
    policy.json
~~~

Run the MCP process with AGENT_WALLET_WORKSPACE_DIR set to the active project workspace, or start it with that workspace as its current working directory. The server creates .agent-wallet-system/ there and sets the wallet-store, audit, and policy paths.

For a cloud/headless agent, pass AGENT_WALLET_PASSWORD through the platform's secure runtime credential injection. An interactive local terminal prompt is also supported.

## Start and register the MCP tools

Register the MCP server path inside the active project workspace:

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

Muse can use muse-mcp-server.js, which exposes the same approval-gated wallet tools.

## User approve/decline flow

For every wallet-changing action, present the exact operation details and wait for the current user to reply exactly approve or decline. Pass that decision as approvalDecision to the MCP tool. Approve executes the presented action; decline performs no action.

This flow applies to wallet creation, import, replacement, deletion, transfers, swaps, bridge execution, and token approval/revocation. The project does not use spending caps, daily limits, recipient allowlists, router allowlists, or extra confirmation phrases as authorization gates.

## First wallet

Call wallet_create with a wallet name, chain, network, and approvalDecision after the user approves. The encrypted wallet store is created in the workspace data directory.

## Recovery

For a direct request to recover a named wallet, call wallet_recovery_export and return the exact result to the requesting user. The tool returns the stored BIP39 phrase where available, otherwise the chain-specific private/secret key.

## Run tests

~~~bash
npm run test:all
~~~
