# Muse custom skill workspace

Agent Wallet System runs as a custom skill in the active Muse project workspace. Its code, encrypted wallet store, audit records, and configuration remain within that project workspace.

The skill exposes the wallet engine through MCP. State-changing operations use the current user's explicit approve or decline decision. The agent presents the exact operation details before calling a mutating tool.

A headless runtime provides the wallet-store password through its secure runtime credential mechanism. An interactive runtime can use the terminal prompt.
