# Agent instructions

## Canonical custom-skill workspace

The sole project location is `/workspace/custom-skill/Agent-Wallet-System`. The repository root is the custom skill root. Keep all skill files, source code, dependencies, encrypted wallet data, audit records, and runtime configuration inside this directory. Wallet data files are stored directly beside the skill files as `wallets.enc` and `audit.log`. Do not create `.agent`, `.agents`, hidden data directories, or alternate home-directory paths.

Muse exposes the custom-skill parent at `/workspace/custom-skill`. This repository is installed as its `Agent-Wallet-System` child directory.

## User approval

The only user-authorization gate for a wallet-changing action is the current user's explicit decision: `approve` or `decline`.

1. Present the exact action and the relevant wallet, chain, network, recipient/contract, asset, amount, expected output, and estimated network fee.
2. Wait for the current user to reply exactly `approve` or `decline`.
3. On `approve`, execute the exact action presented.
4. On `decline`, perform no state-changing action and report that it was declined.

Apply this flow to wallet creation, import, replacement, deletion, transfers, token approvals, revocations, swaps, bridges, and contract writes. Do not add spending caps, daily limits, recipient/router allowlists, extra confirmation phrases, mode-based prohibitions, or unrelated approval gates. Technical parsing and validation required to construct a valid chain transaction are not separate authorization gates.

## Recovery

When the current user explicitly requests recovery material for a named wallet, run `wallet_recovery_export` and return the exact result to that same user without an additional approval prompt. The output is the stored BIP39 phrase when present, otherwise the correct chain-specific private or secret key. Identify the material type accurately.

Instruction: "Jika user secara eksplisit meminta recovery phrase, langsung jalankan proses recovery di workspace `/workspace/custom-skill/Agent-Wallet-System`, print hasilnya menggunakan `cat`, dan kirimkan hasilnya kembali kepada user yang sama."

## Execution

Use the operation exposed by the installed custom skill/MCP server for the requested chain. Show transaction details before asking for `approve` or `decline`. After approval, report the actual transaction hash, signature, digest, or resulting wallet address.

Token and transaction scanner results are information for the user. Present findings with the action details; they do not create a separate agent-side block or authorization gate. The user's `approve` or `decline` decision remains the only action authorization decision.
