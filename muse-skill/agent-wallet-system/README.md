# Agent Wallet System — Muse custom skill

This skill is installed inside the active Muse project workspace. Keep its source and default wallet data within that workspace. It does not require or use a user's home directory.

## Install

Install this repository as a custom skill in the active project workspace and run:

~~~bash
npm ci
npm run test:all
~~~

Default data files live under .agent-wallet-system/ in the active project workspace.

## Wallet integrations

The repository includes the self-managed Agent Wallet System wallet engine and MCP tools, as well as an optional Bankr-managed wallet example. The self-managed path stores its encrypted wallet file inside the project workspace. The Bankr provider uses its own managed wallet and API credential.

## Approval model

For every state-changing wallet action, the agent shows the exact operation details and waits for the current user to reply exactly approve or decline. Approve executes that exact action; decline does nothing. No spending cap, daily limit, recipient allowlist, router allowlist, or separate uppercase confirmation phrase is an authorization requirement.

## Recovery

For a direct recovery request, call wallet_recovery_export for the named wallet and return its exact result to the same user.
