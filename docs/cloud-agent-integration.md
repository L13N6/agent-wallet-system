# Cloud agent integration

## Status

The repository includes serverless-compatible handlers for the read-only API, cloud-agent transaction intents, EIP-191 owner approval, authenticated conversation replies, and the Muse Sensitive Write finalizer for EVM transfers. This is application code for serverless runtimes, not a deploy-ready cloud stack. Local agents continue to use createAgentAdapter() directly.

The read-only handler remains GET-only. Cloud EVM transfers use a prepared intent followed by a separate Sensitive Write finalizer, while signature-based owner approval remains available as an alternative. The intent binds the immutable payload hash, summary hash, combined approval hash, policy hash, one-time nonce, owner identity and expiry. Transfers fail closed when the wallet policy is missing or changes before broadcast.

## Muse runtime and remote signer separation

Muse is only the agent runtime and Custom Connector client. **Do not clone this repository, generate a wallet, or store wallet material in the Muse workspace.** Run the Agent Wallet System transaction backend on a separate VPS/private cloud host controlled by the wallet operator. That backend owns the encrypted wallet store and performs EVM signing and broadcast itself after the Muse Sensitive Write finalizer is invoked.

The Muse workspace contains only the OpenAPI connector and its opaque API bearer credential in Muse Secure Credentials Store. It must never contain the wallet private key, recovery phrase, wallet-store password, encrypted wallet file, signer logs or signing service credentials. The user does not connect a browser wallet or sign every transaction. Muse Sentinel's Allow once / Deny decision is the action-authorization gate; the remote Agent Wallet System signer signs the transaction with its own agent wallet after the intent, summary, policy and expiry checks pass.

Follow [the remote Muse signer integration guide](INSTALL-MUSE-CLOUD.md). The repository contains handler code and integration interfaces, not a turnkey hosted backend or one-command deployment package.

## API surface

The handler exported as createAgentApiHandler() accepts API Gateway HTTP API v2 and REST API v1 event shapes. It supports:

- GET /v1/capabilities
- GET /v1/wallets
- GET /v1/wallets/{walletName}/address
- GET /v1/balances/{chain}/{walletName} where chain is evm, solana, sui, or bitcoin
- GET /v1/portfolio/{walletName}
- GET /v1/audit
- GET /v1/policy
- GET /v1/security/tokens/{network}/{tokenAddress}

See openapi/agent-api.yaml for the complete backend API contract. Use openapi/muse-connector.yaml as the minimal three-operation specification for submitting the Muse connector.

Every route requires a bearer token with at least 32 UTF-8 bytes. The handler compares token digests in constant time, accepts GET only, rejects request bodies and duplicate/unknown query parameters, disables response caching, and fails closed if a read operation returns known secret-bearing fields or binary key material. It returns generic internal errors rather than forwarding provider exceptions.

## Serverless runtime boundary

A serverless deployment must provide the adapter dependencies from the trusted runtime, not from an agent request:

- getPassword({ walletName, network, purpose }) must retrieve the wallet-store master password from a server-side secret manager or equivalent protected credential source. The current wallet store uses one master password for the encrypted store; it is not a per-wallet password database.
- confirm(...) remains an owner-controlled callback for local/write integrations. Cloud EVM writes are exposed through the two-step transaction-intent API: preparation never signs or broadcasts; the separate finalizer must be classified by Muse as Sensitive Write and invoke the same policy-bound execution safeguards.
- The bearer token is a separate high-entropy integration credential. Store it in a cloud secret manager and configure the agent connector's credential store; never put it in prompts, query strings, source code, logs, or wallet records.
- AGENT_WALLET_STORE must point to persistent storage. The current wallet-store implementation is file-backed and synchronous; a serverless deployment must not use an invocation's ephemeral /tmp directory as the wallet database.
- For an AWS reference deployment, Lambda + API Gateway can run this handler, while an EFS access point supplies the persistent wallet-store path. Configure the EFS access point's POSIX identity and directory permissions to satisfy the wallet store's owner-only directory/file checks. Mount it consistently and set AGENT_WALLET_STORE to the mounted encrypted file path. Validate concurrent invocation and lock behavior in the target account before production use.
- Use a dedicated runtime role with the minimum permissions needed to read the API token and wallet-store password secrets and access the selected EFS mount. Do not grant broad account administration permissions to the API function.
- Restrict network egress and configure API Gateway throttling/WAF or equivalent at the deployment layer. The handler itself does not implement distributed rate limiting, tenant isolation, or CORS policy.

## Runtime example

The following is an integration shape, not a deploy-ready AWS template. The secrets provider must be implemented using the cloud SDK and return the wallet-store master password without exposing it to the agent:

\`\`\`javascript
const { createAgentAdapter, createAgentApiHandler } = require('./index');

const walletAdapter = createAgentAdapter({
  getPassword: async ({ walletName, network, purpose }) =>
    secretProvider.getWalletStorePassword({ walletName, network, purpose }),
  confirm: async (approvalRequest) =>
    ownerApprovalProvider.confirmLocally(approvalRequest)
});

const handler = createAgentApiHandler({
  adapter: walletAdapter,
  bearerToken: await secretProvider.getAgentApiToken()
});

exports.handler = handler;
\`\`\`

Do not implement ownerApprovalProvider.confirmLocally as an unconditional true, or as approval inferred from an agent message. The read-only API does not call the confirmation callback.

## Transaction intent and owner approval protocol

The repository also exports createTransactionIntentService(), createAgentTransactionHandler(), and createOwnerApprovalHandler(). These are separate from the read-only handler so the owner approval route can be deployed behind a different identity provider and authorization policy.

The agent handler accepts:
- POST /v1/transaction-intents with an Idempotency-Key header to prepare an EVM transfer intent without signing or broadcasting.
- GET /v1/transaction-intents/{intentId} to retrieve the creating agent's safe intent summary and status.
- POST /v1/transaction-intents/{intentId}/execute with the exact approvedSummary returned from the prepared intent. This is the final Sensitive Write operation and is expected to be classified as Sensitive Write by Muse.

The owner-review response includes separate approve and decline messages with the same payload hash, owner identity, one-time nonce and expiry; only the decision differs. The external owner portal must sign the selected exact message with a supported owner credential.

The cryptographic owner handler accepts only:
- GET /v1/owner/transaction-intents/{intentId} to retrieve exact owner-review details.
- POST /v1/owner/transaction-intents/{intentId}/approve with an approvalProof.
- POST /v1/owner/transaction-intents/{intentId}/decline with an approvalProof.

For Muse, use the OpenAPI Sensitive Write finalizer described below rather than the generic conversation-reply handler. For platforms that deliver authenticated user messages directly, createConversationReplyHandler() accepts POST /v1/owner/conversation-replies. It receives the original provider event; it does not accept a plain ownerId, intentId, and reply object as proof of identity. Configure authenticateConversationReply on createTransactionIntentService() to verify the platform webhook signature or trusted session assertion, enforce event freshness and replay checks, resolve the authenticated platform actor to the configured wallet ownerId, and map the reply to the exact outstanding approval prompt and intent. The callback must return ownerId, intentId, reply, and eventId only after those checks pass. Store the intent-to-prompt mapping when the cloud agent sends the approval request, and require the incoming message to belong to that prompt or its authenticated conversation thread. Never infer owner identity from user-editable message fields.

The chat handler accepts only explicit replies: approve, approved, yes, ya, iya, setuju, ok, okay, oke, lanjut, lanjutkan, or decline, declined, reject, no, tidak, nggak, enggak, batal, cancel. A reply such as maybe, not sure, or yes-but-change-the-amount is ambiguous: the API returns 202, leaves the intent awaiting_approval, and does not sign or broadcast. Changed transaction details require a new intent and a fresh approval prompt. A verified decline changes the intent to declined, releases its reservation, and never invokes execute(). An affirmative reply records approvalMethod=authenticated_chat and then uses the same expiry, payload-hash, policy-revalidation, one-time transition, execution, and unknown-broadcast safeguards as a wallet-signature approval.

This chat path treats a strongly authenticated platform account/session, mapped by trusted backend code to the wallet owner, as the approval credential. It does not perform an EIP-191 personal_sign challenge. Deployments that require a wallet signature must continue to use the approve or decline routes with the existing EIP-191 verifier. If the chat platform cannot provide a cryptographically verifiable event or trusted authenticated actor identity, do not enable the conversation handler; use the owner-signature path instead.

The owner handler requires an authenticateOwner(event) integration. This callback must validate a real owner session/JWT/WebAuthn session using a trusted identity provider and return the verified ownerId. The ownerId is never accepted from the request body or agent credential. A separate verifyApproval callback must cryptographically verify the proof over the exact approval message: decision, intent ID, payload hash, summary hash, combined approval hash, policy hash, one-time nonce, owner ID and expiration. Do not implement either callback as a constant allow/true.

Transaction preparation is delegated to trusted prepare({ agentId, ownerId, request }) code, which must validate chain parameters, simulate/estimate the exact transaction, enforce wallet policy and return a safe summary, immutable executionPayload, policyHash (a SHA-256 hex digest of the effective wallet policy), and policyEnforced: true. Preparation is rejected unless that explicit policy-enforcement result and digest are present. The execute callback is invoked only after owner proof verification, payload-integrity validation, an atomic one-time state transition, and successful policy revalidation. It must sign and broadcast only the exact prepared payload; it must never accept replacement transaction data from the agent during approval.

The service marks an unknown broadcast outcome as execution_unknown and explicitly prevents blind retries. The deployment must reconcile the chain before any recovery action. Declines, expiration, policy rejection and known pre-broadcast execution errors invoke releaseReservations() so any daily-spend reservation can be released. That callback must be idempotent.

For serverless persistence, createDynamoDbIntentStore() accepts an AWS SDK v3 DynamoDB client and GetCommand, TransactWriteCommand and UpdateCommand constructors by dependency injection. It stores the intent record and agent-scoped idempotency item using a DynamoDB transaction, then uses a conditional status update to serialize approvals/execution. The table must have string partition key pk and string sort key sk; enable TTL on the numeric ttl attribute. The in-memory store is for tests only.



### Muse Sensitive Write execution

The Muse flow is two-step and transaction-specific:

1. Muse calls POST /v1/transaction-intents with a fresh Idempotency-Key. This performs read/preflight checks, simulates the native or ERC-20 transfer, estimates the maximum fee, enforces the wallet policy and creates a short-lived intent/reservation. It does not sign or broadcast.
2. Muse reads the safe intent summary with GET /v1/transaction-intents/{intentId}. The response shows the network, chain ID, wallet name, sender, recipient, asset or token contract, amount, maximum estimated fee and gas limit.
3. Muse calls POST /v1/transaction-intents/{intentId}/execute with approvedSummary equal to the exact summary from step 2. This operation is documented in openapi/agent-api.yaml as Sensitive Write. Submit it to Muse with the explicit requested classification Sensitive Write. Every invocation must require the platform's Allow once or Deny decision; never use Always allow.

Requested Muse tool classifications for this API:
- GET /v1/transaction-intents/{intentId}: Read.
- POST /v1/transaction-intents: Write (it creates a pending intent and reserves daily spend; it does not sign or broadcast).
- POST /v1/transaction-intents/{intentId}/execute: Sensitive Write (it can sign and broadcast value).
The intent-creation operation must be disclosed as a Write because it changes durable wallet-system state. Do not classify the transaction finalizer as an ordinary Write or allow Always allow. Muse reviews and assigns the final classifications; the prose annotation here is a request for review, not an approval claim. Use the focused openapi/muse-connector.yaml file when submitting the connector so Muse only receives these three operations.
4. Only after the finalizer endpoint is invoked does the service compare the entire approvedSummary to the stored summary and its commitment hash, verify the intent is still awaiting approval and unexpired, recheck the payload hash, revalidate the current wallet policy, claim the one-time spend reservation, sign and broadcast the immutable prepared payload. Changed recipient, amount, network, token, gas limit or fee summary is rejected. A new transaction requires a new intent and a new Sentinel approval.
5. Deny must stop the finalizer tool invocation. No API execution occurs and no transaction is broadcast. The intent expires after its configured TTL; the reserved daily spend is bounded by the reservation expiry. When Muse polls the intent after expiry, the backend marks it expired and releases its reservation. An execution_unknown response must be reconciled on-chain before any retry.

The finalizer records approvalMethod=muse_sentinel_sensitive_write. This records the execution path selected by the API; it is not a cryptographic Sentinel receipt. The trust boundary is that Muse invokes the operation only after its Sentinel HITL decision, as required by the Muse Sensitive Write classification. The bearer credential is an integration credential stored in Muse Secure Credentials Store and must never appear in agent prompts or tool results. Anyone who independently obtains that credential can call the API outside Muse, so keep it private, rotate it on suspicion of compromise, and keep the backend spending policy restrictive. The backend does not claim to validate a Sentinel-signed approval assertion because Muse's public connector documentation does not publish such an assertion contract.

Muse's published guidelines support OpenAPI connector submissions and describe Sensitive Write as requiring a per-use Allow once or Deny choice, with no Always allow. The submission/review process classifies each tool; the OpenAPI operation description is a requested classification, not a guarantee that Muse has approved it. The platform's current tool annotation portal is documented as coming soon. Follow the current Connector Platform submission process and confirm the finalizer is actually classified Sensitive Write before enabling live-value use.

### Minimum cloud EVM policy

For example, a Sepolia test wallet could use a restrictive policy like this (replace the addresses and amounts with values intentionally approved by the wallet owner):

```json
{
  "version": 1,
  "default": {},
  "wallets": {
    "treasury": {
      "networks": {
        "ethereum-sepolia": {
          "maxPerTransaction": {
            "ETH": "0.02",
            "0x0000000000000000000000000000000000000000": "25"
          },
          "dailySpendLimits": {
            "ETH": "0.05",
            "0x0000000000000000000000000000000000000000": "50"
          },
          "requireRecipientWhitelist": true,
          "allowedRecipients": [
            "0x0000000000000000000000000000000000000002"
          ]
        }
      }
    }
  }
}
```

The ERC-20 address shown above is a placeholder; replace it with the exact token contract address on the selected chain. The per-transaction and daily limit keys must match the native symbol or lower-case token contract address exactly. The daily limit reserves spend before owner approval, and the reservation is released on decline, expiry, policy rejection or a known pre-broadcast failure.

## EVM transaction handler wiring

The EVM cloud executor is exported through createEvmIntentCallbacks(). It retrieves the encrypted wallet-store password from a trusted backend provider separately for preparation and execution; it never accepts a password or key from an agent request.

The following example shows the Muse-only composition. It is wiring code, not a complete AWS deployment; the remote secret provider, IAM role, durable DynamoDB table, persistent wallet storage and API Gateway configuration must be supplied by the deployment.

```javascript
const {
  transactionIntents,
  createEvmIntentCallbacks,
  createAgentTransactionHandler
} = require('./index');

const {
  createDynamoDbIntentStore,
  createTransactionIntentService
} = transactionIntents;

const store = createDynamoDbIntentStore({
  client: dynamoDbDocumentClient,
  commands: {
    GetCommand,
    TransactWriteCommand,
    UpdateCommand
  },
  tableName: process.env.INTENT_TABLE
});

const evmCallbacks = createEvmIntentCallbacks({
  // This signer instance can access exactly one agent wallet.
  allowedWallets: ['muse-sepolia'],
  // Resolve the wallet-store master password only inside this remote backend.
  getPassword: async ({ walletName, network, purpose }) =>
    secretProvider.getWalletStorePassword({ walletName, network, purpose })
});

const service = createTransactionIntentService({
  store,
  ownerId: 'muse-agent-wallet',
  prepare: evmCallbacks.prepare,
  execute: evmCallbacks.execute,
  revalidatePolicy: evmCallbacks.revalidatePolicy,
  releaseReservations: evmCallbacks.releaseReservations,
  // Muse authorization is supplied by the Sensitive Write invocation.
  // Keep EIP-191 owner-wallet approval disabled on this Muse-only service.
  verifyApproval: async () => false
});

exports.agent = createAgentTransactionHandler({
  service,
  bearerToken: await secretProvider.getAgentApiToken(),
  agentIdentity: 'muse-cloud-agent'
});

// Do not expose createOwnerApprovalHandler() on the Muse-only API.
```

Install/inject AWS SDK v3 DynamoDB document-client command constructors in the deployment package. The package does not bundle AWS infrastructure or the AWS SDK. For this Muse-only deployment, expose only the agent transaction handler. Do not deploy the EIP-191 owner approval handler or an owner-signature UI. Muse's Sensitive Write invocation authorizes the transaction action; the remote Agent Wallet System backend signs it with the allowlisted agent wallet.

For non-Muse deployments that deliberately choose direct EIP-191 owner-wallet approval, a separate owner review page obtains the matching `approval.messages.approve` or `approval.messages.decline` object from GET /v1/owner/transaction-intents/{intentId}. The owner wallet signs `transactionIntents.canonicalize(message)` with EIP-191 `personal_sign` / `signMessage`; send the resulting signature as approvalProof. The built-in createEvmApprovalVerifier() recovers the signer and compares it with the trusted address returned by resolveOwnerAddress(). The owner portal must show the full network, chain ID, sender, recipient, asset/token, amount, maximum estimated fee and decision before asking the wallet to sign. The owner-authentication callback and the signature resolver must both map to the same owner identity.

EVM cloud transaction preparation supports only native-asset and ERC-20 transfers. ERC-20 policy entries use the lower-case token contract address as the asset key, and token decimals above 18 are rejected by this cloud path. The service returns `submitted` and a transaction hash after broadcast acceptance; confirmation/receipt polling is not yet integrated into this handler. Solana, Sui, Bitcoin, Uniswap swaps and LI.FI bridges are not enabled through the cloud transaction path yet.

Any execution error without an explicit `broadcastAttempted: false` marker is treated as ambiguous. A transaction result that was returned by the executor but could not be persisted is also marked `execution_unknown`; reservations are not released in that case. Reconcile the chain before attempting recovery. A known pre-broadcast error may safely release a reservation.

## Muse connector setup

Use openapi/muse-connector.yaml as the connector contract; it exposes only intent preparation, intent status and the final Sensitive Write operation. The signer backend must run outside the Muse workspace, keep the encrypted wallet and password-provider integration on its own persistent host, and construct createEvmIntentCallbacks() with an explicit allowedWallets list. Muse stores only the connector credential in Secure Credentials Store. The user does not sign the Ethereum transaction: the backend signs it with the agent wallet after the Sensitive Write request is allowed. Do not expose the EIP-191 owner-signature routes in the Muse-only service. The repository has no hosted endpoint or turnkey infrastructure deployment by default; configure and test the remote backend before connecting Muse.

## Current limitations and next milestone

The repository does not yet ship an AWS SAM/CloudFormation deployment, automated DynamoDB table provisioning, a platform-specific Muse/chat adapter, an owner approval web portal, API Gateway authorizers, distributed rate limiting, tenant isolation, or production receipt reconciliation. EFS is a reference option for the existing file-backed wallet/policy/audit data, not a claim that the wallet store has been validated for multi-tenant production concurrency. The DynamoDB intent table stores transaction-intent state only; it does not replace the encrypted wallet store or policy/audit files.

## Meta Muse connector boundary

Meta Muse's published connector guidance distinguishes Read, Write, and Sensitive Write tools. Sensitive writes require a user approval on every use and offer Allow once or Deny; approval must cover the exact details shown. Muse's Sentinel presents its approval dialog directly in the Muse client and routes the user's decision back to Sentinel, rather than delivering an ordinary conversational reply to the connector webhook. See the [Muse Connector Guidelines](https://platform.muse.ai/docs) and [How We Built Safety Into Muse](https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse).

Therefore, createConversationReplyHandler() is a generic integration point for platforms that provide signed user-message events or trusted session assertions; it is not a Meta Muse approval adapter. Do not wire a model-generated chat reply to this endpoint as a substitute for Muse's Sentinel permission. A Muse connector should expose the actual transaction execution as a Sensitive Write, present the exact network, wallet, asset, amount, recipient and maximum fee, and preserve the wallet service's payload and policy validation. The repository does not yet include the Muse-specific Sensitive Write connector/approval bridge, and the existing EIP-191 owner-signature route remains a separate approval mechanism.
