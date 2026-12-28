# Muse Cloud compatibility status

## Current account assessment

Muse explicitly reported that custom stored-balance wallet access is excluded for the account assessed in this project. The restriction applies to wallet signing and broadcasting even when:

- The encrypted keystore and signer are hosted remotely.
- Muse receives only a scoped API credential through Secure Credentials Store.
- The request is routed through HTTPS, REST, MCP, or Supabase Edge Functions.
- A tool asks for per-use approval.

Muse also reported that no approved crypto-wallet signing connector is available to this account. A Sensitive Write approval prompt cannot override a separate wallet-integration policy restriction.

This section records the account assessment available when this guide was written. It describes the reported account capability at that time; it is not an instruction for an agent to avoid testing wallet tools or integrations exposed by a later runtime/account configuration.

## Reusable implementation

Agent Wallet System provides a provider-agnostic Remote API Mode for agent runtimes that are explicitly authorized to use it. The remote service retains the encrypted wallet store and signer and exposes narrow APIs over HTTPS.

See [Remote API Mode](REMOTE-API-MODE.md) for the architecture, route composition, credential separation, current EVM execution scope, deployment requirements, and limitations.

The legacy Muse OpenAPI file is retained as a reference draft only. Its presence does not mean Muse has approved it.

## Re-test current runtime capabilities

Check the active Muse account for local Node.js execution, stdio MCP registration, controlling-terminal password entry, and wallet-action permissions. Test the local-agent and remote integration paths that are actually exposed. The existing local-agent wallet engine remains available independently of the Bankr provider example.
