# Muse security and wallet-provider boundary

Muse's published security architecture separates its agent runtime cell from host-side credential and privileged connector services. Workspace files and user-installed programs remain in the runtime cell; a custom skill does not register a privileged worker or grant new credential permissions.

For wallet functions, this skill uses Bankr's officially documented Muse integration. The Bankr API credential is stored by Muse in Secure Credentials Store and used by the Bankr CLI/Wallet API. The Bankr wallet is provider-provisioned; the private key is not placed in Muse Library.

A local signer running inside the Muse runtime cell does not automatically gain host-side isolation or privileged credential access. The local-agent profile depends on the tools, terminal, and permissions exposed by the active runtime. Bankr API-key permissions and Sentinel authorization apply when using the Bankr provider path.

Source: https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse
