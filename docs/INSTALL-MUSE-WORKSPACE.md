# Muse profile — signerless boundary

The Agent Wallet System **does not enable workspace-local private-key signing in Muse mode**. The local encrypted wallet engine is intended for trusted local-agent runtimes only. Muse's agent policy explicitly rejects the model where an agent-controlled process can decrypt a wallet key and sign transactions, even when the key is encrypted at rest and never returned to the model.

## What the Muse profile does

- Does not create, import, unlock or decrypt a wallet in the Muse workspace.
- Does not register the local-agent MCP server.
- Does not expose local wallet, signing or broadcast tools.
- Requires an independent transaction signer, such as a provider-managed TEE or MPC service, with private keys kept outside the Muse workspace and outside agent-controlled processes.

The repository includes `muse-mcp-server.js` only as a fail-closed guard. It exposes no wallet tools, has no wallet-store or agent-adapter dependency, and returns an explanatory error if a local signing operation is attempted.

## TEE/MPC integration status

This repository does not currently bundle a provider-specific TEE/MPC connector. The existing remote Agent Wallet API and cloud transaction-intent code use a separately deployed software signer and encrypted wallet store; **they must not be described as TEE/MPC custody** merely because they run on a VPS or behind HTTPS. A provider integration must document how the provider creates and retains keys in its protected signing boundary, how transactions are authorized, and how signed transactions are returned without exposing private keys to Muse.

## What to do

For a Muse deployment, select a provider-managed TEE/MPC wallet integration and connect its supported API/MCP tools. Keep the provider's credentials in Muse's supported secure credential mechanism and ensure its signing policy enforces network, recipient, per-transaction and daily limits.

For the encrypted workspace-local agent wallet, use [INSTALL-LOCAL-AGENT.md](INSTALL-LOCAL-AGENT.md) with a trusted local-agent runtime instead. Do not copy that local MCP server configuration into Muse.
