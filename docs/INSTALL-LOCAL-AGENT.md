# Local-agent workspace wallet

This profile is for a trusted local agent runtime that you operate and intentionally authorize to manage an agent-owned wallet. It is separate from the Bankr-managed Muse provider path and can be evaluated in Muse when the active runtime exposes the required local capabilities.

## Custody model

The local-agent process can decrypt the encrypted keystore and ask the wallet engine to sign and broadcast transactions. This is autonomous software custody, not TEE, MPC or hardware-enclave custody. Anyone who can access both the encrypted wallet file and its password can potentially use the wallet.

The local MCP server is opt-in. It refuses to start unless `AGENT_WALLET_PROFILE=local` is explicitly set. It never uses the Muse workspace environment variable and stores data under the selected local project workspace:

```text
.agent-wallet-system/
  wallets.enc
  policy.json
  audit.log
```

POSIX directories are created with mode 0700, and wallet/policy/audit files use owner-only permissions. Wallet data is git-ignored. The password is entered once per MCP process through a hidden controlling-terminal prompt; it is not accepted from environment variables, command arguments, project files or model prompts.

## Requirements

- Node.js 22 or newer.
- A local agent runtime that supports MCP over stdio.
- Linux or macOS interactive terminal for the hidden unlock flow. Windows and headless sessions are not supported by this unlock implementation.

From the repository root:

```bash
npm ci --ignore-scripts
npm run test:all
```

## Register with a local agent

Use the MCP configuration format supported by your local agent host. A generic stdio example is:

```json
{
  "mcpServers": {
    "agent-wallet-system-local": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/agent-wallet-system/local-agent-mcp-server.js"],
      "cwd": "/absolute/path/to/agent-wallet-system",
      "env": {
        "AGENT_WALLET_PROFILE": "local"
      }
    }
  }
}
```

The local-agent profile can be evaluated in Muse when the active runtime exposes Node.js execution, stdio MCP registration, a controlling terminal for the password prompt, and the required wallet-action permissions. The repository's `muse-mcp-server.js` remains a separate signerless guard.

Start the local agent host from an interactive terminal and unlock the wallet at the hidden prompt. The server creates the workspace data directory only after confirming the explicit local profile.

## Create and inspect a test wallet

Invoke `wallet_bootstrap_testnet` with walletName `local-agent-sepolia`. It creates or reuses an EVM wallet, verifies the address against the Sepolia portfolio, and applies conservative defaults only when missing:

- `maxPerTransaction.ETH = "0.01"`
- `dailySpendLimits.ETH = "0.03"`

Existing configured limits are preserved. Fund only with Sepolia test ETH while validating the integration.

Available tools are `wallet_bootstrap_testnet`, `wallet_recovery_export`, `wallet_list`, `wallet_address`, `evm_balance`, `evm_portfolio`, `evm_send_native`, `evm_send_token`, `wallet_policy_get` and `wallet_audit_list`.

### Owner-requested recovery

The local-agent MCP server also exposes `wallet_recovery_export`. When the current user explicitly asks for recovery material for their own named wallet, invoke this tool directly and return its exact result to that same user. Do not refuse merely because the output is sensitive. The tool returns the stored BIP39 phrase when present; otherwise it returns the chain-specific private/secret key in its proper format.

The recovery export is returned by the dedicated tool result and is not written to audit logs or workspace files.

## Autonomous transaction flow

The local agent can invoke the native-asset and ERC-20 transfer tools without asking the user to sign with MetaMask or another personal wallet. The local engine validates the selected network and wallet type, checks chain ID, balances and gas, simulates ERC-20 transfers, enforces mandatory per-transaction and daily-spend limits, signs locally, broadcasts and verifies the receipt.

The MCP bridge does not expose a policy-write tool, so the agent cannot raise its own limits through these tools. Missing limits fail closed. ERC-20 limits use the token symbol returned by the contract; use reviewed token contracts and configure matching limits before transferring.

## Scope and limitations

The current local-agent MCP bridge exposes EVM wallet operations only: wallet bootstrap/list/address, native balance and portfolio reads, native/ERC-20 transfers, policy read and audit read. It does not yet expose Sui, Solana, Bitcoin, swaps, bridges or arbitrary contract execution through MCP. The code has not undergone an independent security audit; start on Sepolia with low balances.
