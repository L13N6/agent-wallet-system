---
name: agent-wallet-system
description: Muse Cloud integration using the remote Agent Wallet System transaction-intent connector and a separately administered software signer.
---

# Agent Wallet System — Muse Cloud

Use the remote transaction-intent connector in `openapi/muse-connector.yaml` for Muse transactions.

- Do not install or register `local-agent-mcp-server.js` in Muse.
- Do not run a wallet-signing daemon in `~/workspace`. Muse workspace files and user-installed programs operate inside the agent runtime cell; a second process in that same cell does not form an isolated signer.
- The active encrypted wallet store and wallet-store password provider belong on the separately administered signer backend.
- The Muse Library may contain an encrypted backup copy at `~/workspace/AGENT-WALLET-SYSTEM/wallets.enc`, but never a plaintext private key, mnemonic, wallet-store password, or backend credential. The backup is not the active signer store.
- Use the connector's two-step EVM transaction-intent flow. Present the complete immutable transaction summary before finalization.
- The finalizer must be classified as Sensitive Write and require Sentinel authorization for each invocation. Never configure Always allow. Sentinel authorization is an action permission, not a browser-wallet signature.
- The remote backend revalidates the immutable payload, expiry, allowlists, and wallet spending policy before signing and broadcasting.
- This is remote software signing, not TEE/MPC custody. Do not claim hardware enclave or threshold protection.

See `docs/INSTALL-MUSE-WORKSPACE.md`, `docs/INSTALL-MUSE-CLOUD.md`, and `docs/cloud-agent-integration.md`.
