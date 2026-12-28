# Muse custom skill workspace integration

Agent Wallet System is a custom skill for the active Muse project workspace. Install the repository and its workspace data in the project workspace exposed to Muse, not in a user's home directory.

## Install

Place this repository under the active project workspace, then install dependencies:

~~~bash
npm ci
npm run test:all
~~~

The default workspace data directory is:

~~~text
.agent-wallet-system/
  wallets.enc
  audit.log
  policy.json
~~~

Set AGENT_WALLET_WORKSPACE_DIR to the active project workspace when the process working directory is elsewhere. For headless execution, provide AGENT_WALLET_PASSWORD through the runtime's secure credential injection.

## MCP registration

Register muse-mcp-server.js or local-agent-mcp-server.js from the path inside the active project workspace. Both expose the Agent Wallet System wallet tools and use the workspace data directory.

## User approval

Every state-changing operation uses exactly the current user's approve or decline decision. The agent presents the wallet, chain, recipient/contract, amount, expected output and fee, then waits for the user's explicit reply. Approve executes the presented action; decline performs no action.

No spending cap, daily limit, recipient allowlist, router allowlist, or extra confirmation phrase is used as an authorization gate.

## Bankr provider option

The Bankr-backed skill is an optional provider-managed wallet integration. It is separate from the self-managed Agent Wallet System wallet store. Use it when the user chooses a Bankr-managed wallet; use the Agent Wallet System MCP tools when the user chooses a self-managed wallet and those tools are installed in the active workspace.

The Bankr API credential belongs in Muse Secure Credentials Store. It is not a wallet private key.
