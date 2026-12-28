# Agent Wallet System: library versus Muse provider

The repository contains wallet-engine modules for EVM, Solana, Sui, and Bitcoin, an AES-256-GCM encrypted keystore, wallet policy and audit components, portfolio/security helpers, and transaction-intent logic.

The Bankr workflow and self-managed Agent Wallet System profile provide different custody models. Compare their capabilities:

| Capability | Agent Wallet System library | Muse skill via Bankr |
|---|---|---|
| EVM wallet | Library can create/manage its own wallet in supported runtimes | Bankr account provisions an EVM address |
| Solana wallet | Library supports Solana wallet operations | Bankr account provisions a Solana wallet |
| Private-key file in Muse Library | Not enabled by this Muse integration | Not provided |
| Balance/portfolio | Library supports chain reads when configured | Bankr Wallet API/CLI after credential setup |
| Transfers/swaps | Library code supports selected operations by runtime/profile | Bankr typed Wallet API/CLI subject to key permissions and Sentinel |
| Muse signer | Local-agent profile can sign when its runtime tools and permissions are exposed | Bankr provider signs through its own wallet service |

The Bankr integration is an external provider dependency and does not transform the Agent Wallet System local keystore into Bankr-managed storage. The local-agent MCP profile remains a separate integration path whose availability depends on the active runtime.

Project source: https://github.com/L13N6/agent-wallet-system
