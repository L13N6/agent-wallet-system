# Muse Cloud compatibility status

## Current account assessment

Muse explicitly reported that custom stored-balance wallet access is excluded for the account assessed in this project. The restriction applies to wallet signing and broadcasting even when:

- The encrypted keystore and signer are hosted remotely.
- Muse receives only a scoped API credential through Secure Credentials Store.
- The request is routed through HTTPS, REST, MCP, or Supabase Edge Functions.
- A tool asks for per-use approval.

Muse also reported that no approved crypto-wallet signing connector is available to this account. A Sensitive Write approval prompt cannot override a separate wallet-integration policy restriction.

**Do not register the legacy `openapi/muse-connector.yaml` on this account.** Do not install a signer in the Muse workspace or disguise wallet operations as generic database/API calls.

## Reusable implementation

Agent Wallet System provides a provider-agnostic Remote API Mode for agent runtimes that are explicitly authorized to use it. The remote service retains the encrypted wallet store and signer and exposes narrow APIs over HTTPS.

See [Remote API Mode](REMOTE-API-MODE.md) for the architecture, route composition, credential separation, current EVM execution scope, deployment requirements, and limitations.

The legacy Muse OpenAPI file is retained as a reference draft only. Its presence does not mean Muse has approved it.

## Revisit criteria

Re-test Muse compatibility only after Muse explicitly confirms that custom wallet execution is permitted for the account, or provides an approved wallet connector with documented signing and authorization semantics.

Until then, use Remote API Mode only with another runtime that authorizes the wallet operations. The existing local-agent wallet engine remains unchanged.
