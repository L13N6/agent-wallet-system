# Cloud agent integration

Agent Wallet System is deployed as a custom skill in the cloud agent's active project workspace. Its default wallet store, audit log, and configuration live in .agent-wallet-system/ beneath that workspace. Do not instruct a cloud agent or user to use a home-directory path.

## Workspace and credentials

Set AGENT_WALLET_WORKSPACE_DIR to the active project workspace. The default store path resolves to .agent-wallet-system/wallets.enc. For headless execution, inject AGENT_WALLET_PASSWORD through the runtime's secure credential provider.

## Wallet authorization

All wallet-changing operations use the current user's explicit approve or decline reply. Present the exact wallet, chain, network, recipient/contract, asset, amount, expected output, and estimated network fee before requesting the decision. After approve, execute that exact prepared operation. After decline, no write is performed.

Do not apply spending caps, daily limits, recipient allowlists, router allowlists, or additional confirmation phrases as authorization gates.

## Local workspace MCP

The repository provides local-agent-mcp-server.js and muse-mcp-server.js. Both expose the Agent Wallet System tool set through stdio MCP and store wallet data in the active project workspace. Configure the MCP process with AGENT_WALLET_WORKSPACE_DIR and inject the wallet password using the runtime credential provider.

## Remote transaction API

The repository also provides a remote transaction-intent API. The agent prepares an EVM native or ERC-20 transfer intent, displays its exact summary, and forwards the user's approve or decline choice. The backend executes only the exact transaction summarized to the user.

The remote API is a software-signer deployment. The repository supplies handlers and connector contracts; the deployment supplies persistent project storage, credentials, network access, and the agent connector.
