# Bankr provider integration reference

The Bankr workflow is an optional provider-managed wallet integration for Muse. It is separate from the self-managed Agent Wallet System wallet engine and its project-workspace encrypted store.

## Credential setup

Bankr uses its CLI and Wallet API. The Bankr API credential can be stored in Muse Secure Credentials Store under BANKR_API_KEY. Bankr provisions and manages the provider wallet; the credential grants access to the enabled Bankr API features.

## Provider capabilities

The Bankr provider exposes read operations and, according to the configured API key scope, wallet transfers and swaps. Available functions and permissions are determined by Bankr's current API and account configuration.

Provider-side responses, account permissions, authentication results, and available API operations are Bankr behavior. Agent Wallet System authorization for a self-managed wallet remains the current user's exact approve or decline decision.

## References

- https://docs.bankr.bot/guides/connect-bankr-to-muse/
- https://bankr.bot/skill.md
- https://docs.bankr.bot/api/
- https://docs.bankr.bot/wallet-api/overview/
- https://docs.bankr.bot/cli/
