# Muse Cloud workspace integration

This guide is for the Muse assistant at muse.ai and its dedicated cloud VM. It is not an installation guide for the local Muse Code CLI.

## Important runtime boundary

Muse's Secure VM is a cloud computer, not the user's desktop. However, Muse's workspace, its agent harness, and the programs users install or run from that workspace are inside the same agent runtime cell. Muse's host-side security services (including credential storage, privileged connector workers, and Sentinel) run outside that cell and are managed by Muse.

Consequently, starting a second Node.js daemon in `~/workspace/AGENT-WALLET-SYSTEM/` does **not** make it a security-isolated signer. The agent runtime can interact with workspace files and user-installed programs. This repository does not provide a supported way to register a custom host-side `privsep` worker with Muse.

## Supported Muse architecture

Use the remote transaction-intent connector:

1. Deploy the Agent Wallet System signer backend on a separately administered VPS or private-cloud service. Keep its active encrypted wallet store, wallet-store password provider, policy, audit log, and durable transaction-intent store on that backend.
2. Configure the backend with the persistent storage path and a server-side secret provider. The password must never be passed in an agent prompt, an API request, a command argument, or a Muse workspace file.
3. Publish `openapi/muse-connector.yaml` as a Muse custom connector, replacing the example server URL with the backend's HTTPS URL.
4. Store the opaque API bearer credential in Muse's Secure Credentials Store. Do not put it in the workspace, a skill file, a shell command, or a conversation.
5. Have Muse prepare an EVM transfer intent, inspect and present the complete returned summary, then invoke the separate finalizer as a **Sensitive Write**. The finalizer must require Sentinel authorization for each invocation; never set it to Always allow.
6. The remote backend revalidates the immutable transaction payload, expiry, and wallet policy before it signs and broadcasts. The user does not sign an EVM transaction with a browser wallet. Sentinel's Allow once / Deny is an action-authorization decision, not an EVM wallet signature.

See [INSTALL-MUSE-CLOUD.md](INSTALL-MUSE-CLOUD.md) and [cloud-agent-integration.md](cloud-agent-integration.md).

## Muse Library folder

The user may keep an encrypted backup copy in the visible workspace folder:

```text
~/workspace/AGENT-WALLET-SYSTEM/
└── wallets.enc
```

The file must remain an encrypted keystore. Never place a plaintext private key, mnemonic, wallet-store password, or backend API credential there. The backup copy is not the active signing store: the active store remains on the remote signer backend. This repository does not currently implement automatic backup synchronization between that backend and Muse Library.

The Muse Library link uses the workspace file path, for example:

```text
https://muse.ai/library/files?file=%2Fworkspace%2FAGENT-WALLET-SYSTEM%2F
```

## Security properties and limitations

- The remote signer is a software signer. A VPS, HTTPS, file encryption, and a secret manager do not make it TEE or MPC custody.
- Compromise of the signer host, its runtime identity, its password provider, or an authorized signer credential may permit signing within configured policy limits.
- Apply explicit wallet allowlists, network allowlists, per-transaction caps, daily limits, recipient restrictions where suitable, persistent audit logs, and rate limits.
- Keep low balances during testnet and initial production validation.
- If the requirement is hardware-backed or threshold signing, integrate a verified provider-managed TEE/MPC system instead of describing this software signer as one.

## Current implementation boundary

The repository contains the framework-neutral transaction-intent handlers, policy-bound EVM callbacks, and the Muse OpenAPI contract. It is not a turnkey hosted service. Backend hosting, persistent intent storage, server-side password retrieval, owner/wallet configuration, HTTPS, and monitoring must be supplied by the deployment. The current transaction-intent execution adapter supports EVM native and ERC-20 transfers; other chain families and swap/bridge execution need separate cloud callbacks.
