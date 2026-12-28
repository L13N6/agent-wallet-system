# Cloud agent workspace integration

Agent Wallet System is a custom skill. Install the repository, run its MCP server, and store the encrypted wallet data inside the cloud agent's active project workspace. Do not use or recommend a home-directory path.

## Workspace layout

~~~text
<active-project-workspace>/
  agent-wallet-system/
  .agent-wallet-system/
    wallets.enc
    audit.log
    policy.json
~~~

Set AGENT_WALLET_WORKSPACE_DIR to the active project workspace. The default wallet store is .agent-wallet-system/wallets.enc beneath the installed project directory. For headless execution, pass AGENT_WALLET_PASSWORD through the cloud runtime's secure credential injection.

## Approval

Every state-changing wallet action is authorized by the current user's exact approve or decline reply. The agent presents the exact transaction details and waits for the user's decision. Approve executes the presented action; decline performs no action.

No spending caps, daily limits, recipient allowlists, router allowlists, or additional confirmation phrases are used as authorization gates.

## Cloud transaction integrations

The project includes local/Muse MCP tools and a separate remote transaction-intent API. Use the MCP profile when the runtime can run the Node.js process and stdio MCP tools in its project workspace. Use the remote API when the wallet engine is deployed as a separate service and the agent has access to that connector.

The remote API is a software-signer deployment. It requires the deployment to provide persistent storage, runtime credential injection, and the approve/decline decision from the current user. It is not a turnkey hosted service.
