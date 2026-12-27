# Remote API Mode

## Purpose

Remote API Mode exposes the existing Agent Wallet System engine to an agent runtime over HTTPS. It is provider-agnostic: the API belongs to Agent Wallet System, not Bankr, OKX, Supabase, or a particular agent platform.

The remote service owns the encrypted wallet store and performs signing/broadcasting. The agent receives public wallet information and transaction summaries, never private keys, recovery phrases, the wallet-store password, decrypted wallet objects, or execution payloads.

Remote API Mode does not replace Local Agent Mode. Both use the same wallet engine and policy modules, with separate runtime adapters.

## Existing components

- `agent-api.js`: bearer-authenticated, read-only wallet, balance, portfolio, audit, policy, and token-inspection routes.
- `transaction-api.js`: transaction intent creation/status and final execution routes, plus separate owner-approval handlers.
- `transaction-intents.js`: expiring intents, idempotency, immutable payload/summary hashes, atomic state transitions, policy revalidation, reservation release, and ambiguous-broadcast handling.
- `agent-adapter.js` / `createEvmIntentCallbacks()`: trusted backend password retrieval and callbacks into the existing EVM transaction engine.
- `createDynamoDbIntentStore()`: durable transaction-intent persistence. It stores intent state only; it does not replace encrypted wallet storage, policy, or audit persistence.
- `remote-api.js`: framework-neutral HTTP router composing read, transaction, and optional owner-approval handlers.

## API composition

Create the handlers inside the trusted server runtime:

```js
const {
  createAgentApiHandler,
  createAgentTransactionHandler,
  createRemoteApiHandler
} = require('./index');

const readHandler = createAgentApiHandler({
  adapter: readOnlyWalletAdapter,
  bearerToken: await secretProvider.getReadApiToken()
});

const agentTransactionHandler = createAgentTransactionHandler({
  service: transactionIntentService,
  bearerToken: await secretProvider.getAgentApiToken(),
  executeBearerToken: await secretProvider.getExecuteCapabilityToken(),
  agentIdentity: 'agent-runtime-01'
});

exports.handler = createRemoteApiHandler({
  readHandler,
  agentTransactionHandler,
  ownerApprovalHandler
});
```

This is composition guidance, not a turnkey deployment. The application must inject the secret provider, durable intent store, transaction callbacks, owner identity provider (if used), RPC configuration, and persistent paths.

## Credential boundaries

Use separate high-entropy credentials:

| Credential | Allowed purpose |
|---|---|
| Read API token | Read-only wallet and portfolio endpoints |
| Agent API token | Create transaction intents and read their status |
| Execute capability token | Invoke the transaction finalizer only |
| Owner identity/approval credential | Approve or decline through the separately deployed owner handler |

The agent and execute tokens must be different. The execute capability token is not a cryptographic approval receipt. It is a narrowly scoped backend capability: the agent token cannot use it, and the execute token cannot create or inspect intents. Protect each token in a secure credential store or server-side secret manager. Never place credentials in prompts, query strings, source code, logs, or wallet records.

The owner handler uses a separate `authenticateOwner(event)` integration. The agent bearer token must never be accepted as owner identity. An authenticated conversation-reply adapter must validate the platform's original signed webhook/session assertion, check freshness/replay, and bind the reply to the exact owner, conversation, and pending intent. A plain model-generated reply is not an approval proof.

## Transaction lifecycle

Current remote write support covers EVM native-asset and ERC-20 transfers:

1. The agent submits a typed transfer request with a fresh `Idempotency-Key`.
2. The backend validates wallet/network allowlists, exact amounts, token contract, balance, transaction simulation, maximum fee, spending policy, and reservation requirements.
3. The backend creates a short-lived intent and returns a safe summary. No signing or broadcast occurs.
4. The host runtime displays the exact wallet, network, chain ID, sender, recipient, asset/token, amount, fee cap, and gas limit, then obtains its required approval.
5. The runtime invokes the finalizer with the exact unchanged summary using the separate execution capability.
6. The backend checks the summary commitment, payload hash, expiry, one-time state transition, and current policy before signing and broadcasting the immutable prepared payload.

A changed transaction detail requires a new intent and approval. Decline, expiry, policy change, and known pre-broadcast failure release the reservation. An ambiguous broadcast result becomes `execution_unknown`; reconcile chain state before any retry.

The existing finalizer can record `approvalMethod=runtime_sensitive_write_gate_unverified` when that integration path is selected. This is an audit label, **not a cryptographically verified Sentinel receipt**. A platform must enforce its own approval gate before calling the finalizer. For any runtime where approval cannot be independently established, use an authenticated owner approval mechanism instead.

## Supported scope and limitations

| Capability | Current Remote API Mode |
|---|---|
| Wallet metadata, public addresses | Implemented |
| EVM, Solana, Sui, Bitcoin balance reads | Implemented through read adapter |
| Portfolio, audit, policy, token inspection | Implemented through read adapter |
| EVM native transfer with intent/approval | Implemented |
| EVM ERC-20 transfer with intent/approval | Implemented |
| Remote Solana/Sui/Bitcoin signing | Not implemented |
| Remote swaps and bridges | Not implemented |
| Receipt polling/reconciliation endpoint | Not implemented |
| Multi-tenant isolation and distributed rate limiting | Deployment responsibilities |
| One-command cloud deployment | Not included |

Remote signing currently uses the existing encrypted software keystore. It is **not TEE/MPC**. During signing, the trusted backend process and its secret provider can access decrypted key material. Operate it on a separately administered host, restrict administrative access, and keep wallet balances limited.

## Deployment requirements

- HTTPS endpoint and network ingress restrictions.
- Separate read, agent, execute, and owner credentials.
- Trusted server-side secret provider for the wallet-store password; it must never return the password to the agent.
- Persistent, access-controlled storage for `wallets.enc`, policy, audit data, and wallet state. Do not use ephemeral serverless `/tmp` as the active wallet store.
- Durable intent store with atomic conditional transitions. The DynamoDB adapter requires string `pk` and `sk` keys and a numeric TTL attribute.
- Restrictive cloud runtime identity, rate limits, WAF/API gateway controls, monitoring, backup/restore tests, and testnet validation.

The repository supplies reusable handlers and contracts, not a turnkey infrastructure package. Validate concurrent access and file-lock behavior on the target storage before production use.

## Muse compatibility

The Muse account assessed for this project explicitly reported that custom stored-balance wallet execution is excluded, including calls routed through third-party REST APIs, MCP, Supabase, or remote signers. A per-use approval prompt does not override that restriction.

Do not register the legacy `openapi/muse-connector.yaml` on this account. Revisit only after Muse explicitly confirms that the account is eligible for custom wallet execution or provides an approved wallet connector. The API is still reusable with any independent runtime that permits the operation.
