# Agent Wallet System and provider integrations

The Agent Wallet System repository contains a self-managed encrypted wallet engine and MCP tools for EVM, Solana, Sui, and Bitcoin. It stores its wallet data under .agent-wallet-system/ inside the active project workspace.

The optional Bankr integration is a separate provider-managed wallet path. It does not replace or control the self-managed Agent Wallet System wallet store.

| Capability | Agent Wallet System workspace wallet | Bankr provider |
|---|---|---|
| Custody | Encrypted project-workspace wallet store | Provider-managed wallet |
| EVM/Solana | Wallet engine operations exposed through MCP | Provider API/CLI support |
| Sui/Bitcoin | Wallet engine operations where implemented | Provider-dependent |
| Recovery | wallet_recovery_export for the project wallet | Provider's recovery workflow |
| Authorization | User approve/decline | Provider-supported operation authorization |

The active custom skill workspace is the location for the skill source and default wallet files. No home-directory path is required.
