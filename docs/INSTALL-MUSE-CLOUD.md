# Muse Cloud — remote software-signer deployment

This is the supported Muse integration when the signing service must be separate from Muse's agent runtime. It targets the Muse assistant's cloud VM and custom connector, not the local Muse Code CLI.

## Architecture

Muse calls the remote Agent Wallet System backend through [muse-connector.yaml](../openapi/muse-connector.yaml). The backend owns the active encrypted wallet store and performs EVM signing and broadcast. Muse receives public wallet metadata, balances, and safe transaction summaries; it never receives the wallet-store password or private key.

The backend is a **remote software signer**, not a TEE/MPC signer. It must run on a separately administered VPS or private-cloud service. Do not run the signer process from the Muse workspace: user-installed programs and workspace files are inside Muse's agent runtime cell, and a separate process in that cell is not an independent security domain.

The Muse transaction flow is two-step:

1. The agent creates a short-lived intent. The backend validates the wallet allowlist, network, recipient, amount, balance, simulation, fee cap, and spending policy. No transaction is signed or broadcast.
2. Muse obtains the prepared intent summary and presents the exact details. It calls the finalizer classified as **Sensitive Write**. Sentinel's per-use Allow once / Deny decision authorizes the action; it is not a user wallet signature. The backend revalidates the payload hash, summary hash, expiry, and current policy, then signs and broadcasts once.

Never configure the finalizer as Always allow.

## Deployment requirements

- A separately administered host with Node.js 22 or newer and HTTPS.
- Persistent storage for the encrypted wallet store, wallet policy, audit log, and durable transaction intents.
- A server-side secret provider for the wallet-store master password. The provider must not return the password to the agent.
- Separate high-entropy agent and owner credentials, with minimum route privileges.
- A deployment-specific approval verifier and executor integration.
- Rate limiting, monitoring, backup/restore tests, and RPC/provider configuration.

The repository contains framework-neutral handlers and OpenAPI contracts, not a complete production deployment. Review [cloud-agent-integration.md](cloud-agent-integration.md) before deployment.

## Configure Muse

1. Deploy the backend and set the production HTTPS URL in `servers[0].url` of `openapi/muse-connector.yaml`.
2. Register that OpenAPI document as a Muse custom connector.
3. Put the opaque agent bearer token in Muse Secure Credentials Store. Never include it in a prompt, workspace file, skill, command line, URL, or tool output.
4. During connector review, classify `executeSensitiveEvmTransfer` as **Sensitive Write** and require Sentinel authorization for each call. Do not grant Always allow.
5. Enable only the wallet names and EVM networks configured by the backend. Test with a low-value Sepolia wallet first.

The agent should present the wallet, network, chain ID, sender, recipient, asset/token contract, amount, maximum estimated fee, and gas limit before it calls the finalizer. It must pass the exact `approvedSummary` returned by `getTransactionIntent`; it must not edit any field. If Sentinel denies the action, stop without retrying.

## Wallet files in Muse Library

The active encrypted wallet store belongs on the remote signer backend. An encrypted backup copy may be stored under `~/workspace/AGENT-WALLET-SYSTEM/wallets.enc` so it is visible in Muse Library. That copy is not the active signing store. Do not put the wallet-store password or signer credential beside it. The repository does not currently include automatic backup synchronization, so do not claim that the Library copy is kept in sync.

## Security limitations

Remote software signing is not TEE/MPC. The signer host and its secret provider can access the wallet key during signing. Protect them as a high-value service, restrict administrative access, and use wallet allowlists and strict spending limits. If provider-managed hardware-backed or threshold signing is required, replace the software signer with a verified TEE/MPC provider and document that provider's custody boundary.

No wallet funds were moved or transaction was broadcast by installing this connector. The first live transaction must be separately tested and authorized.
