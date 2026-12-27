# Cloud agent integration

## Status

The repository now includes a serverless-compatible HTTP handler and OpenAPI contract for **read-only cloud agent access**. This is the first cloud integration layer; it is not yet a complete cloud wallet deployment. Local agents continue to use createAgentAdapter() directly and retain the existing read/write operations behind the host's credential and approval callbacks.

The cloud API deliberately does not expose transfers, swaps, bridges, wallet creation/import/deletion, policy writes, or approval bypasses. Those operations require a separate asynchronous transaction-intent workflow that binds owner approval to the exact network, wallet, recipient, token, amount, fee limits, and calldata before broadcast.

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

See openapi/agent-api.yaml for the connector contract.

Every route requires a bearer token with at least 32 UTF-8 bytes. The handler compares token digests in constant time, accepts GET only, rejects request bodies and duplicate/unknown query parameters, disables response caching, and fails closed if a read operation returns known secret-bearing fields or binary key material. It returns generic internal errors rather than forwarding provider exceptions.

## Serverless runtime boundary

A serverless deployment must provide the adapter dependencies from the trusted runtime, not from an agent request:

- getPassword({ walletName, network, purpose }) must retrieve the wallet-store master password from a server-side secret manager or equivalent protected credential source. The current wallet store uses one master password for the encrypted store; it is not a per-wallet password database.
- confirm(...) remains an owner-controlled callback for local/write integrations. Cloud write operations are not exposed by this API while a durable asynchronous approval protocol is absent.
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

The agent handler accepts only:
- POST /v1/transaction-intents with an Idempotency-Key header and a validated JSON request.
- GET /v1/transaction-intents/{intentId} for the creating agent identity.

The owner-review response includes separate approve and decline messages with the same payload hash, owner identity, one-time nonce and expiry; only the decision differs. The external owner portal must sign the selected exact message with a supported owner credential.

The owner handler accepts only:
- GET /v1/owner/transaction-intents/{intentId} to retrieve exact owner-review details.
- POST /v1/owner/transaction-intents/{intentId}/approve with an approvalProof.
- POST /v1/owner/transaction-intents/{intentId}/decline with an approvalProof.

The owner handler requires an authenticateOwner(event) integration. This callback must validate a real owner session/JWT/WebAuthn session using a trusted identity provider and return the verified ownerId. The ownerId is never accepted from the request body or agent credential. A separate verifyApproval callback must cryptographically verify the proof over the exact approval message: decision, intent ID, payload hash, policy hash, one-time nonce, owner ID and expiration. Do not implement either callback as a constant allow/true.

Transaction preparation is delegated to trusted prepare({ agentId, ownerId, request }) code, which must validate chain parameters, simulate/estimate the exact transaction, enforce wallet policy and return a safe summary, immutable executionPayload, policyHash (a SHA-256 hex digest of the effective wallet policy), and policyEnforced: true. Preparation is rejected unless that explicit policy-enforcement result and digest are present. The execute callback is invoked only after owner proof verification, payload-integrity validation, an atomic one-time state transition, and successful policy revalidation. It must sign and broadcast only the exact prepared payload; it must never accept replacement transaction data from the agent during approval.

The service marks an unknown broadcast outcome as execution_unknown and explicitly prevents blind retries. The deployment must reconcile the chain before any recovery action. Declines, expiration, policy rejection and known pre-broadcast execution errors invoke releaseReservations() so any daily-spend reservation can be released. That callback must be idempotent.

For serverless persistence, createDynamoDbIntentStore() accepts an AWS SDK v3 DynamoDB client and GetCommand, TransactWriteCommand and UpdateCommand constructors by dependency injection. It stores the intent record and agent-scoped idempotency item using a DynamoDB transaction, then uses a conditional status update to serialize approvals/execution. The table must have string partition key pk and string sort key sk; enable TTL on the numeric ttl attribute. The in-memory store is for tests only.

## Current limitations and next milestone

This stage does not ship an AWS SAM/CloudFormation deployment, a DynamoDB storage driver, a hosted owner portal, a transaction-intent queue, asynchronous approval callbacks, tenant isolation, or automated cloud infrastructure tests. EFS is a reference option for retaining the existing encrypted file store, not a claim that the current wallet store has been validated for multi-tenant production concurrency.

The next cloud milestone should implement persisted transaction intents with one-time nonce, expiry, idempotency, exact-payload digest, owner authentication, approval/rejection callbacks, and a separate executor. Only after those tests pass should cloud write endpoints be added to OpenAPI.