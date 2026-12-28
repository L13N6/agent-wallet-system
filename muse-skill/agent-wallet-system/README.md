# Agent Wallet System — Muse Assistant Skill

Version: **0.2.0**

This package gives Muse a practical wallet workflow through Bankr's officially documented Muse integration. Bankr provisions and operates the wallet; Muse uses the Bankr CLI/Wallet API and stores the Bankr API key in Muse Secure Credentials Store.

## Contents

- \`SKILL.md\` — complete Muse wallet workflow.
- \`skill.yaml\` — skill catalog metadata.
- \`references/bankr-muse-integration.md\` — provider setup, permissions, and commands.
- \`references/agent-wallet-system-boundaries.md\` — project library versus Muse provider integration.

## Install

Give Muse this ZIP or the GitHub folder and ask it to install the skill folder, then verify it can load \`SKILL.md\`.

After installation, install/load the complete official Bankr skill (including its references) and connect Bankr using its official Muse guide:

https://docs.bankr.bot/guides/connect-bankr-to-muse/

Muse should check for \`bankr\` and \`BANKR_API_KEY\` before reporting a wallet as ready. The user must add the API key using Muse Secure Credentials Store, not chat.

## Important custody limitation

This is not a self-hosted private-key wallet in the Muse Library. Bankr provisions and operates the wallet. Muse stores only the Bankr API credential in its Secure Credentials Store. The raw wallet private key is not made available in this skill or saved as \`wallets.enc\` in the workspace.

If the requirement is specifically to store and inspect a self-managed encrypted Agent Wallet System keystore in \\`~/workspace/AGENT-WALLET-SYSTEM/\\`, this Bankr-backed integration does not provide that storage model. The repository's local-agent MCP profile is a separate option whose compatibility depends on the Node.js, stdio MCP, terminal, and permission capabilities exposed by the active Muse runtime.

## Official references

- https://docs.bankr.bot/guides/connect-bankr-to-muse/
- https://bankr.bot/skill.md
- https://docs.bankr.bot/wallet-api/overview/
- https://docs.bankr.bot/security/developer-api/
- https://docs.bankr.bot/cli/
- https://github.com/L13N6/agent-wallet-system
