---
name: agent-wallet-system
description: Muse profile boundary for Agent Wallet System. Prevent workspace-local private-key signing; use only an independent TEE/MPC signer integration for Muse transactions.
---

# Agent Wallet System — Muse profile

**Do not use workspace-local wallet signing in Muse.** The Muse profile is intentionally signerless because a local MCP child process can access the encrypted wallet file and decrypt the private key. That is still agent-controlled private-key custody, even if no secret is returned to the model.

- Do not register `local-agent-mcp-server.js` in Muse.
- Do not create, import, unlock or decrypt an Agent Wallet System keystore in the Muse workspace.
- The repository's `muse-mcp-server.js` is a fail-closed guard and exposes no wallet tools.
- A Muse transaction integration requires an independent provider-managed TEE/MPC signer. Its private keys must remain outside the Muse workspace and outside agent-controlled processes.
- The existing remote Agent Wallet API is a software signer running on a separate backend. Do not call it TEE/MPC custody unless a provider's actual protected signing boundary is independently verified.

The repository does not currently bundle a provider-specific TEE/MPC connector. See `docs/INSTALL-MUSE-WORKSPACE.md` for this profile boundary and `docs/INSTALL-MUSE-CLOUD.md` for the separate software-signer architecture.
