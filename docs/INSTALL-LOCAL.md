# Install Agent Wallet System in the custom-skill workspace

The repository root is the custom skill. The canonical Muse location is:

`/workspace/custom-skill/Agent-Wallet-System`

Keep the code, package files, Node dependencies, encrypted wallet data, audit records, and configuration inside that folder.

## Requirements

- Node.js 22 or newer.
- Git and npm.
- An agent runtime that supports Node.js execution and stdio MCP.

## Install

From the custom-skill parent workspace:

```bash
git clone https://github.com/L13N6/agent-wallet-system.git Agent-Wallet-System
cd Agent-Wallet-System
npm ci
npm run test:all
```

## Workspace data

The default files live directly in the custom skill directory:

```text
/workspace/custom-skill/Agent-Wallet-System/
  wallets.enc
  audit.log
```

No separate project data folder or home-directory location is used.

## MCP registration

Register the server path within this custom skill directory. The MCP process working directory should be `/workspace/custom-skill/Agent-Wallet-System`:

```json
{
  "mcpServers": {
    "agent-wallet-system": {
      "type": "stdio",
      "command": "node",
      "args": ["/workspace/custom-skill/Agent-Wallet-System/muse-mcp-server.js"],
      "cwd": "/workspace/custom-skill/Agent-Wallet-System"
    }
  }
}
```

## User approve/decline flow

For every wallet-changing action, present the exact operation details and wait for the current user to reply exactly `approve` or `decline`. Pass that decision as `approvalDecision` to the MCP tool. `approve` executes the presented action; `decline` performs no state change.

## First wallet

Call `wallet_create` with a wallet name, chain, network, and `approvalDecision: "approve"` only after the user has approved the presented creation request.

## Recovery

For a direct request to recover a named wallet, call `wallet_recovery_export` and return the exact result to the requesting user. The tool returns the stored BIP39 phrase where available, otherwise the chain-specific private/secret key.

## Run tests

```bash
npm run test:all
```
