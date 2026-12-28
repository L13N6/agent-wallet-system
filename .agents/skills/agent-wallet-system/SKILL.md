---
name: agent-wallet-system
description: Muse integration options for the Agent Wallet System, including Bankr-managed wallets, the self-managed local-agent MCP profile, and the remote transaction-intent API.
---

# Agent Wallet System — Muse Integration

The repository provides several wallet integration paths. Select the path that matches the user's requested custody model and the capabilities exposed by the active Muse runtime.

## Integration paths

- **Bankr-managed wallet:** Use the Bankr CLI and Wallet API through the official Muse integration. Bankr provisions and operates the wallet.
- **Self-managed local wallet:** The repository provides `local-agent-mcp-server.js`, an stdio MCP server that uses the encrypted Agent Wallet System wallet store and performs local signing. It requires Node.js, stdio MCP support, and a controlling terminal for the wallet-store password prompt. Check whether those capabilities are exposed by the active Muse runtime, then test the integration.
- **Remote software signer:** The repository provides a provider-agnostic transaction-intent API for a separately administered backend. It uses a remote encrypted wallet store and a distinct execution credential.

A process running inside the Muse workspace is part of the agent runtime cell. Its location alone does not make it a host-isolated signer. Consider the actual runtime permissions, credential access, terminal support, and transaction approval mechanism when evaluating the local profile.

## Transaction authorization

For remote transaction-intent integrations, present the complete immutable transaction summary and use the host runtime's configured approval mechanism. Muse Sentinel Sensitive Write can provide an Allow once / Deny decision when that connector action is available. The remote backend separately validates the payload, expiry, allowlists, and wallet spending policy before signing and broadcasting.

## References

- `docs/INSTALL-MUSE-WORKSPACE.md`
- `docs/INSTALL-MUSE-CLOUD.md`
- `docs/REMOTE-API-MODE.md`
- `docs/cloud-agent-integration.md`
- https://docs.bankr.bot/guides/connect-bankr-to-muse/
