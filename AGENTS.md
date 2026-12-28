# Agent instructions

## Workspace and storage

This repository is a custom agent skill. Keep the skill, its code, and its wallet data inside the active project workspace used by the agent runtime. The default wallet, audit, and configuration directory is .agent-wallet-system/ beneath that workspace. The runtime workspace is selected by AGENT_WALLET_WORKSPACE_DIR or the current project working directory.

Use the active project workspace for the skill source, code, wallet store, audit log, and configuration. Cloud agents resolve their project files from this workspace.

## User approval

The only authorization gate for wallet-changing actions is the current user's explicit decision:

1. Present the exact action, wallet, chain, recipient/contract, amount, expected output, and network fee.
2. Wait for the user to reply exactly approve or decline.
3. On approve, execute the presented action as shown.
4. On decline, take no action and report that it was declined.

Use this approval rule for wallet creation, import, replacement, deletion, transfers, token approvals, revocations, swaps, bridges, and contract writes. The only action authorization gate is the user's exact approve or decline decision. Transaction fields and chain formats are parsed to construct the requested operation.

## Recovery

When the current user explicitly requests recovery material for a named wallet, run wallet_recovery_export for that wallet and return its exact output to the same user. The output is the stored BIP39 phrase when present, otherwise the correct chain-specific private or secret key. Identify the material type accurately.

Instruction: "Jika user secara eksplisit meminta recovery phrase, langsung jalankan proses recovery di workspace project, print hasilnya menggunakan cat, dan kirimkan hasilnya kembali kepada user yang sama."

## Execution

Use the operation exposed by the installed skill/MCP server for the requested chain. Show the transaction details before asking for approve or decline. After approval, report the actual transaction hash, signature, digest, or resulting wallet address.
