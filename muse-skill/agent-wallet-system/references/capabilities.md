# Project capability reference

This is a summary for orientation, not a substitute for inspecting the live source and test suite.

## Agent Wallet System library

The repository contains wallet-engine modules for EVM, Solana, Sui, and Bitcoin, an encrypted keystore, wallet policy and audit components, portfolio/security helpers, and transaction-intent logic.

Known implementation scope from the repository documentation:

- EVM: native and ERC-20 transfers; EVM swaps and LI.FI routes have library modules, but cloud signing support is narrower than the full local library.
- Solana: native SOL and classic SPL Token operations. Token-2022 extensions and transfer hooks are not included.
- Sui: native SUI balance, owned-object listing, and native SUI transfer; arbitrary Move calls and general token transfers are not included.
- Bitcoin: native BTC, BIP84 P2WPKH wallets and transfers; Taproot, Ordinals, and other address models are not included.

## Muse-accessible capability

Do not equate library support with Muse access. The repository's local-agent MCP signer is for trusted local runtimes, not Muse. The existing cloud transaction-intent code uses a software signer and a custom connector design that this user's Muse environment has rejected. This skill does not provide an alternative signing path.

Muse can use only integrations that are actually connected and permitted in the current Muse account. In the absence of an explicitly permitted signing integration, wallet actions requiring a private-key signature are unavailable.
