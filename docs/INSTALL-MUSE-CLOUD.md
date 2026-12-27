# Legacy remote software signer — not the Muse profile

This guide documents the repository's optional remote transaction-intent architecture for agent runtimes that explicitly permit a separately hosted software signer. It is **not** a TEE/MPC implementation and must not be used to satisfy a policy that forbids agent-controlled private-key custody.

**Muse profile:** do not follow this guide to connect Muse. Muse's profile in this repository is signerless. It does not permit a local workspace signer or this legacy remote software signer. A Muse integration requires an independent provider-managed TEE/MPC signer whose private keys remain inside the provider's protected signing boundary and outside agent-controlled processes. The repository does not yet bundle a provider-specific TEE/MPC connector. See [INSTALL-MUSE-WORKSPACE.md](INSTALL-MUSE-WORKSPACE.md).

## Architecture

The legacy deployment stores an encrypted Agent Wallet System keystore on a separately administered host. The application decrypts that key in the signer process and signs/broadcasts transactions after its configured authorization callback and wallet policy checks.

This is software custody on a remote host. Network separation, HTTPS, an encrypted file and a secret manager do not transform it into TEE or MPC custody.

## Deployment requirements

- A separately administered host with persistent storage.
- Node.js 22 or newer.
- An encrypted wallet store, wallet policy, audit log and durable transaction-intent store.
- Independent authentication for agent and owner-facing routes.
- A trusted secret provider for the wallet-store password.
- A deployment-specific approval verifier and executor integration.

The repository contains framework-neutral handlers and OpenAPI contracts, but no turnkey production server, no provider-managed TEE, and no complete infrastructure deployment. Review [cloud-agent-integration.md](cloud-agent-integration.md) and [openapi/agent-api.yaml](../openapi/agent-api.yaml) before using this legacy architecture.

## Security limitations

The remote signer process can decrypt and use the private key. Compromise of that host, its runtime account, its password provider or an authorized API credential may allow signing within the configured policy. Keep test funds and restrictive policies during evaluation. Do not describe this architecture as hardware enclave, TEE or MPC protection.
