# Muse Code workspace-native agent wallet

This is the recommended Muse Code integration when the wallet must belong to the same project workspace as the agent. The MCP process and existing wallet engine run locally; no extra VPS, remote signer API, HTTPS signer endpoint or external secret manager is required.

## Workspace data

The MCP server stores all runtime wallet data under:

```text
.agent-wallet-system/
  wallets.enc
  policy.json
  audit.log
```

The directory is created with POSIX mode 0700. The wallet store uses the repository's AES-256-GCM encryption with scrypt key derivation and protected file permissions. The directory is git-ignored.

The wallet process decrypts the key only for the requested operation and signs/broadcasts locally. MCP results expose public addresses, balances, transaction hashes and status; secret fields and binary values are blocked. The master password is read once per MCP process from a hidden controlling-terminal prompt. It is not stored in environment variables, command-line arguments or project settings.

This is local encrypted software custody, not OKX's server-side TEE, MPC or hardware-enclave custody. Anyone with both the encrypted wallet file and its password can use it.

## Requirements and test

- Muse Code with local stdio MCP support.
- Node.js 22 or newer.
- Linux or macOS interactive terminal for the current hidden-unlock implementation. Windows and headless sessions are not supported by this unlock flow yet.

From the project root:

```bash
npm ci --ignore-scripts
npm run test:all
```

## Register the MCP server

Muse Code reads user settings from `$XDG_CONFIG_HOME/muse/settings.json`, or `~/.config/muse/settings.json`. Merge this entry into the existing settings and preserve unrelated entries. The current canonical format requires `schema_version: 1` and the `mcpServers` root key:

```json
{
  "schema_version": 1,
  "mcpServers": {
    "agent-wallet-system": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/agent-wallet-system/muse-mcp-server.js"],
      "cwd": "/absolute/path/to/agent-wallet-system",
      "enabled": true,
      "required": true
    }
  }
}
```

Muse Code also accepts legacy `mcp_servers`, `transport` and `mode` spellings in user settings, but the canonical form above is preferred. The `schema_version` field must not be omitted.

Use the absolute path inside the workspace. Start a new interactive Muse Code session and enter the wallet-store password into the hidden terminal prompt once. Run `/mcp` and check that the `agent-wallet-system` tools are listed.

The project skill is at `.agents/skills/agent-wallet-system/SKILL.md`. Validate it with:

```bash
muse skills validate ./.agents/skills/agent-wallet-system
muse skills list
```

## Create and fund a test wallet

Invoke `wallet_bootstrap_testnet` with walletName `muse-agent-sepolia`. It creates or reuses the EVM wallet, checks its public address against the Sepolia portfolio and installs missing conservative Sepolia ETH limits:

- `maxPerTransaction.ETH = "0.01"`
- `dailySpendLimits.ETH = "0.03"`

Existing configured limits are preserved. The tool returns the public address and portfolio. Fund only with Sepolia test ETH while validating the integration.

## Agent signing

Muse can invoke `evm_send_native` and `evm_send_token`. The local engine validates the selected chain, checks balance and gas, simulates token transfer, enforces mandatory per-transaction and daily-spend limits, signs with its local wallet, broadcasts and checks the receipt. Native and token transfer limits are mandatory for this bridge; missing limits cause the operation to fail closed. ERC-20 limits are keyed by the token symbol returned by the contract. The agent cannot change its own limits through MCP.

The user does not connect MetaMask and does not submit a wallet signature for each transaction. This is different from Muse's host-level tool approval. Muse Code's Auto-review profile controls eligible tool-call approvals; it does not change model-level custody rules or grant permission to use a wallet that the active agent policy has locked.

**Important compatibility boundary:** a stdio MCP server runs as an ordinary child process with the user's privileges and is outside Muse Code's shell sandbox. The local signer process can decrypt the workspace keystore and sign transactions. Therefore, a policy that forbids an agent-controlled process from holding or using wallet keys will reject this workspace-local model even though the key is encrypted at rest and never returned in MCP output. Do not try to bypass that policy by changing tool descriptions, disabling the sandbox or using `--yolo`. In that environment, use an independent TEE/MPC signer; the key must remain outside the Muse workspace and outside the agent-controlled process. Keep wallet limits enabled regardless of the host approval profile.

## Current scope

The local Muse bridge exposes wallet bootstrap/list/address, EVM native balance and portfolio reads, native/ERC-20 transfers, policy read and audit read. It does not yet expose Sui, Solana, Bitcoin, swaps, bridges or arbitrary contract execution through MCP. The code has not undergone an independent security audit; begin on Sepolia and use low balances.
