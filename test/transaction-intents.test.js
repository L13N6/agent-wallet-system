'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createMemoryIntentStore,
  createTransactionIntentService,
  createEvmApprovalVerifier,
  canonicalize,
  digest
} = require('../transaction-intents');
const {
  createAgentTransactionHandler,
  createOwnerApprovalHandler,
  createConversationReplyHandler
} = require('../transaction-api');

const OWNER = 'wallet-owner-1';
const AGENT = 'cloud-agent-muse';
const TOKEN = 'a-very-long-test-agent-token-with-more-than-32-bytes';
const EXECUTE_TOKEN = 'a-distinct-long-execution-token-with-more-than-32-bytes';
const ID = '11111111-1111-4111-8111-111111111111';
const REQUEST = { operation: 'evm.transferNative', walletName: 'main', network: 'ethereum-sepolia', to: '0x0000000000000000000000000000000000000002', amount: '0.01' };

function fixture(overrides = {}) {
  const events = [];
  const { store: suppliedStore, ...callbackOverrides } = overrides;
  const store = suppliedStore || createMemoryIntentStore();
  const callbacks = {
    prepare: async ({ request }) => ({
      summary: {
        operation: request.operation, walletName: request.walletName, network: request.network,
        chainId: '11155111', from: '0x0000000000000000000000000000000000000001',
        to: request.to, asset: 'ETH', amount: request.amount,
        estimatedMaximumFee: '0.00002 ETH', gasLimit: '25200'
      },
      executionPayload: { walletName: request.walletName, network: request.network, to: request.to, wei: '10000000000000000', gasLimit: '21000' },
      policyHash: digest({ version: 1, default: { maxPerTransaction: { ETH: '1' } } }),
      policyEnforced: true
    }),
    execute: async ({ executionPayload }) => {
      events.push(['execute', executionPayload]);
      return { status: 'submitted', txHash: '0xfeedbeef', network: executionPayload.network };
    },
    verifyApproval: async ({ ownerIdentity, approvalMessage, approvalProof }) =>
      ownerIdentity === OWNER && approvalProof === 'valid-proof-' + approvalMessage.decision,
    revalidatePolicy: async () => true,
    releaseReservations: async (event) => { events.push(['release', event.reason]); },
    ...overrides
  };
  const service = createTransactionIntentService({
    store, ownerId: OWNER, idGenerator: () => ID,
    ...callbacks
  });
  return { service, store, events };
}

test('intent service requires storage and transaction callbacks, while policy callbacks are optional', () => {
  assert.throws(() => createTransactionIntentService({ ownerId: OWNER }), /durable intent store/);
  assert.doesNotThrow(() => createTransactionIntentService({
    store: createMemoryIntentStore(), ownerId: OWNER,
    prepare: async () => ({}), execute: async () => ({})
  }));
});

test('agent creates an expiring prepared intent without exposing its execution payload', async () => {
  const { service } = fixture();
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000001' });
  assert.equal(intent.status, 'awaiting_approval');
  assert.equal(intent.summary.to, REQUEST.to);
  assert.equal(intent.payloadHash.length, 64);
  assert.equal(intent.transaction, null);
  assert.equal(Object.hasOwn(intent, 'executionPayload'), false);
});

test('idempotency returns the same intent and rejects a changed request', async () => {
  const { service } = fixture();
  const first = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000002' });
  const second = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000002' });
  assert.equal(first.intentId, second.intentId);
  await assert.rejects(() => service.createIntent({
    agentId: AGENT, request: { ...REQUEST, amount: '0.02' }, idempotencyKey: 'req-000000000000002'
  }), /different transaction request/);
});

test('agent cannot read another agent transaction intent', async () => {
  const { service } = fixture();
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000003' });
  await assert.rejects(() => service.getForAgent('other-agent', intent.intentId), { statusCode: 404 });
});

test('owner approval requires a verified proof and executes only once', async () => {
  const { service, events } = fixture();
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000004' });
  const ownerView = await service.getForOwner(OWNER, intent.intentId);
  assert.equal(ownerView.approval.messages.approve.payloadHash, intent.payloadHash);
  assert.ok(ownerView.approval.messages.approve.nonce.length > 20);
  assert.equal(ownerView.approval.messages.approve.decision, 'approve');
  assert.equal(ownerView.approval.messages.decline.decision, 'decline');
  const completed = await service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'approve', approvalProof: 'valid-proof-approve'
  });
  assert.equal(completed.status, 'submitted');
  assert.equal(completed.transaction.txHash, '0xfeedbeef');
  assert.equal(events.filter(([name]) => name === 'execute').length, 1);
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'approve', approvalProof: 'valid-proof-approve'
  }), /not awaiting approval/);
});

test('decline releases reservations and never invokes the executor', async () => {
  const { service, events } = fixture();
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000005' });
  const result = await service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'decline', approvalProof: 'valid-proof-decline'
  });
  assert.equal(result.status, 'declined');
  assert.equal(events.some(([name]) => name === 'execute'), false);
  assert.deepEqual(events, [['release', 'owner-declined']]);
});

test('an explicit user approval is not blocked by missing or changed spending policy', async () => {
  const { service, events } = fixture({
    revalidatePolicy: async () => false,
    prepare: async ({ request }) => ({
      summary: { operation: request.operation, walletName: request.walletName, network: request.network, to: request.to, amount: request.amount },
      executionPayload: { walletName: request.walletName, network: request.network, to: request.to, amount: request.amount }
    })
  });
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000006' });
  const result = await service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'approve', approvalProof: 'valid-proof-approve'
  });
  assert.equal(result.status, 'submitted');
  assert.equal(events.some(([name]) => name === 'execute'), true);
});

test('approval proof is bound to decision, payload hash, nonce, owner and expiry', async () => {
  const captured = [];
  const { service } = fixture({ verifyApproval: async (input) => { captured.push(input); return true; } });
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000007' });
  await service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'decline', approvalProof: 'any-valid-proof-value'
  });
  const message = captured[0].approvalMessage;
  assert.equal(message.decision, 'decline');
  assert.equal(message.payloadHash, intent.payloadHash);
  assert.ok(message.nonce);
  assert.equal(message.ownerId, OWNER);
  assert.equal(message.expiresAt, intent.expiresAt);
});

test('tampered stored payload is stopped before signature verification or execution', async () => {
  const { service, store, events } = fixture();
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000008' });
  const record = await store.get(intent.intentId);
  record.executionPayload.to = '0x0000000000000000000000000000000000000009';
  await store.transition(intent.intentId, 'awaiting_approval', record);
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'approve', approvalProof: 'valid-proof-approve'
  }), /integrity check/);
  assert.equal(events.some(([name]) => name === 'execute'), false);
});

test('unknown broadcast outcome is persisted and never blindly retried', async () => {
  const { service, store, events } = fixture({ execute: async () => {
    const error = new Error('RPC timeout after send');
    error.broadcastAttempted = true;
    throw error;
  }});
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000009' });
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'approve', approvalProof: 'valid-proof-approve'
  }), { statusCode: 202 });
  assert.equal((await store.get(intent.intentId)).status, 'execution_unknown');
  assert.equal(events.some(([name]) => name === 'release'), false);
});

test('transaction intent preparation does not require spending policy fields', async () => {
  const { service } = fixture({ prepare: async ({ request }) => ({
    summary: { operation: request.operation, amount: request.amount },
    executionPayload: { operation: request.operation, amount: request.amount }
  })});
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000013'
  });
  assert.equal(intent.status, 'awaiting_approval');
});

test('executor response without a transaction identifier is treated as unknown, never retried', async () => {
  const { service, store, events } = fixture({ execute: async () => ({ status: 'submitted' }) });
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000016' });
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId, decision: 'approve', approvalProof: 'valid-proof-approve'
  }), { statusCode: 202 });
  assert.equal((await store.get(intent.intentId)).status, 'execution_unknown');
  assert.equal(events.some(([name]) => name === 'release'), false);
});

test('secret-bearing prepared data is rejected', async () => {
  const { service } = fixture({ prepare: async () => ({
    summary: { operation: 'test' }, executionPayload: { to: '0x1', privateKey: 'secret' }
  })});
  await assert.rejects(() => service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000010'
  }), /Secret-bearing/);
});

test('HTTP agent handler requires its own bearer token and idempotency key', async () => {
  const { service } = fixture();
  const handler = createAgentTransactionHandler({ service, bearerToken: TOKEN, executeBearerToken: EXECUTE_TOKEN, agentIdentity: AGENT });
  const unauthorized = await handler({ requestContext: { http: { method: 'POST' } }, rawPath: '/v1/transaction-intents', headers: {}, body: '{}' });
  assert.equal(unauthorized.statusCode, 401);
  const missingKey = await handler({
    requestContext: { http: { method: 'POST' } }, rawPath: '/v1/transaction-intents',
    headers: { authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(REQUEST)
  });
  assert.equal(missingKey.statusCode, 400);
});

test('agent and execution credentials are distinct and separately scoped', async () => {
  const { service } = fixture();
  assert.throws(
    () => createAgentTransactionHandler({ service, bearerToken: TOKEN, executeBearerToken: TOKEN, agentIdentity: AGENT }),
    /must be different/
  );
  const handler = createAgentTransactionHandler({
    service, bearerToken: TOKEN, executeBearerToken: EXECUTE_TOKEN, agentIdentity: AGENT
  });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-remote-scope-0001'
  });
  const executeTokenRead = await handler({
    requestContext: { http: { method: 'GET' } },
    rawPath: '/v1/transaction-intents/' + intent.intentId,
    headers: { authorization: 'Bearer ' + EXECUTE_TOKEN }
  });
  const executeTokenCreate = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/transaction-intents',
    headers: { authorization: 'Bearer ' + EXECUTE_TOKEN, 'idempotency-key': 'req-remote-scope-0002' },
    body: JSON.stringify(REQUEST)
  });
  assert.equal(executeTokenRead.statusCode, 401);
  assert.equal(executeTokenCreate.statusCode, 401);
});

test('HTTP owner approval cannot be accessed with agent identity alone', async () => {
  const { service } = fixture();
  const agentHandler = createAgentTransactionHandler({ service, bearerToken: TOKEN, executeBearerToken: EXECUTE_TOKEN, agentIdentity: AGENT });
  const ownerHandler = createOwnerApprovalHandler({
    service,
    authenticateOwner: async (event) => event.ownerAuthenticated ? { ownerId: OWNER } : null
  });
  const created = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000011' });
  const event = {
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/transaction-intents/' + created.intentId + '/approve',
    headers: { authorization: 'Bearer ' + TOKEN },
    body: JSON.stringify({ approvalProof: 'valid-proof-approve' })
  };
  assert.equal((await ownerHandler(event)).statusCode, 401);
  assert.equal((await agentHandler(event)).statusCode, 404);
});

test('approval HTTP route requires exactly one proof field and owner authentication', async () => {
  const { service } = fixture();
  const ownerHandler = createOwnerApprovalHandler({
    service, authenticateOwner: async () => ({ ownerId: OWNER })
  });
  const intent = await service.createIntent({ agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000012' });
  const badBody = await ownerHandler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/transaction-intents/' + intent.intentId + '/decline',
    body: JSON.stringify({ approvalProof: 'valid-proof-decline', ownerId: OWNER })
  });
  assert.equal(badBody.statusCode, 400);
});

test('canonical payload digest is stable across object key order', () => {
  assert.equal(digest({ b: 2, a: 1 }), digest({ a: 1, b: 2 }));
});


test('EVM approval verifier accepts only the signature for the exact approval message', async () => {
  const { Wallet } = require('ethers');
  const owner = Wallet.createRandom();
  const verifyApproval = createEvmApprovalVerifier({
    resolveOwnerAddress: async (ownerId) => ownerId
  });
  const message = {
    domain: 'Agent Wallet System',
    purpose: 'Approve exactly one prepared wallet transaction',
    decision: 'approve',
    intentId: ID,
    payloadHash: 'a'.repeat(64),
    policyHash: 'b'.repeat(64),
    nonce: 'unique-one-time-nonce',
    ownerId: owner.address,
    expiresAt: Date.now() + 60_000
  };
  const signature = await owner.signMessage(canonicalize(message));
  assert.equal(await verifyApproval({
    ownerIdentity: owner.address, approvalMessage: message, approvalProof: signature
  }), true);
  assert.equal(await verifyApproval({
    ownerIdentity: owner.address,
    approvalMessage: { ...message, decision: 'decline' },
    approvalProof: signature
  }), false);
  assert.equal(await verifyApproval({
    ownerIdentity: '0x0000000000000000000000000000000000000001',
    approvalMessage: message, approvalProof: signature
  }), false);
});

test('approval verifier message exactly matches the owner review decline challenge', async () => {
  const captured = [];
  const { service } = fixture({
    verifyApproval: async ({ approvalMessage }) => { captured.push(approvalMessage); return true; }
  });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000017'
  });
  const ownerView = await service.getForOwner(OWNER, intent.intentId);
  await service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId,
    decision: 'decline', approvalProof: 'any-valid-proof-value'
  });
  assert.deepEqual(captured[0], ownerView.approval.messages.decline);
});

test('executor error explicitly marked pre-broadcast safely fails and releases reservation', async () => {
  const { service, store, events } = fixture({
    execute: async () => {
      const error = new Error('Preflight failed before send');
      error.broadcastAttempted = false;
      throw error;
    }
  });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000018'
  });
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId,
    decision: 'approve', approvalProof: 'valid-proof-approve'
  }), { statusCode: 502 });
  assert.equal((await store.get(intent.intentId)).status, 'failed');
  assert.ok(events.some(([name, reason]) => name === 'release' && reason === 'execution-failed-before-broadcast'));
});

test('storage failure after executor returns a transaction is marked unknown and never releases funds', async () => {
  const base = createMemoryIntentStore();
  let failSubmittedTransition = true;
  const store = {
    get: (...args) => base.get(...args),
    getByIdempotency: (...args) => base.getByIdempotency(...args),
    create: (...args) => base.create(...args),
    transition: async (...args) => {
      const nextIntent = args[2];
      if (nextIntent.status === 'submitted' && failSubmittedTransition) {
        failSubmittedTransition = false;
        throw new Error('DynamoDB timeout after broadcast result');
      }
      return base.transition(...args);
    }
  };
  const { service, events } = fixture({ store });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000019'
  });
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER, intentId: intent.intentId,
    decision: 'approve', approvalProof: 'valid-proof-approve'
  }), { statusCode: 202 });
  assert.equal((await store.get(intent.intentId)).status, 'execution_unknown');
  assert.equal(events.some(([name]) => name === 'release'), false);
});


test('authenticated chat yes executes the exact prepared intent only after platform identity verification', async () => {
  const { service, events, store } = fixture({
    authenticateConversationReply: async (event) => {
      if (event.headers?.['x-platform-signature'] !== 'valid-test-signature') {
        throw new Error('Invalid platform signature');
      }
      const message = JSON.parse(event.body);
      if (message.platformUser !== 'verified-owner-account') throw new Error('Unknown platform user');
      return {
        ownerId: OWNER,
        intentId: message.intentId,
        reply: message.text,
        eventId: message.eventId
      };
    }
  });
  const handler = createConversationReplyHandler({ service });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000020'
  });
  const body = JSON.stringify({
    platformUser: 'verified-owner-account',
    intentId: intent.intentId,
    text: 'approve',
    eventId: 'chat-event-0001'
  });
  const invalid = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    headers: { 'x-platform-signature': 'invalid' },
    body
  });
  assert.equal(invalid.statusCode, 401);
  assert.equal(events.some(([name]) => name === 'execute'), false);

  const accepted = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    headers: { 'x-platform-signature': 'valid-test-signature' },
    body
  });
  assert.equal(accepted.statusCode, 200);
  const result = JSON.parse(accepted.body).data;
  assert.equal(result.status, 'submitted');
  assert.equal(result.approvalMethod, 'authenticated_chat');
  assert.equal((await store.get(intent.intentId)).approvalEventId, 'chat-event-0001');
  assert.equal(events.filter(([name]) => name === 'execute').length, 1);
});

test('authenticated chat decline never invokes the executor and releases the reservation', async () => {
  const { service, events } = fixture({
    authenticateConversationReply: async (event) => ({
      ownerId: OWNER,
      intentId: JSON.parse(event.body).intentId,
      reply: 'decline',
      eventId: 'chat-event-decline-1'
    })
  });
  const handler = createConversationReplyHandler({ service });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000021'
  });
  const response = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    headers: { 'x-platform-signature': 'verified-by-test-adapter' },
    body: JSON.stringify({ intentId: intent.intentId })
  });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.status, 'declined');
  assert.equal(events.some(([name]) => name === 'execute'), false);
  assert.ok(events.some(([name, reason]) => name === 'release' && reason === 'owner-declined'));
});

test('ambiguous chat replies leave the intent pending and do not execute', async () => {
  let reply = 'maybe, perhaps';
  let eventNumber = 0;
  const { service, events, store } = fixture({
    authenticateConversationReply: async (event) => ({
      ownerId: OWNER,
      intentId: JSON.parse(event.body).intentId,
      reply,
      eventId: 'chat-event-ambiguous-' + (++eventNumber)
    })
  });
  const handler = createConversationReplyHandler({ service });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000022'
  });
  const invoke = () => handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    body: JSON.stringify({ intentId: intent.intentId })
  });
  const unclear = await invoke();
  assert.equal(unclear.statusCode, 202);
  assert.equal(JSON.parse(unclear.body).data.replyStatus, 'unclear');
  assert.equal((await store.get(intent.intentId)).status, 'awaiting_approval');
  assert.equal(events.some(([name]) => name === 'execute'), false);

  reply = 'approve';
  const accepted = await invoke();
  assert.equal(accepted.statusCode, 200);
  assert.equal(JSON.parse(accepted.body).data.status, 'submitted');
  assert.equal(events.filter(([name]) => name === 'execute').length, 1);
});

test('conversation reply from a non-owner account or for an unknown intent is rejected', async () => {
  const { service, events } = fixture({
    authenticateConversationReply: async (event) => JSON.parse(event.body)
  });
  const handler = createConversationReplyHandler({ service });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000023'
  });
  const wrongOwner = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    body: JSON.stringify({
      ownerId: 'some-other-owner', intentId: intent.intentId,
      reply: 'yes', eventId: 'chat-event-other-owner'
    })
  });
  assert.equal(wrongOwner.statusCode, 403);
  assert.equal(events.some(([name]) => name === 'execute'), false);

  const wrongIntent = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    body: JSON.stringify({
      ownerId: OWNER, intentId: '22222222-2222-4222-8222-222222222222',
      reply: 'yes', eventId: 'chat-event-wrong-intent'
    })
  });
  assert.equal(wrongIntent.statusCode, 404);
  assert.equal(events.some(([name]) => name === 'execute'), false);
});

test('conversation route fails closed when no platform authenticator is configured', async () => {
  const { service, events } = fixture();
  const handler = createConversationReplyHandler({ service });
  const response = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/v1/owner/conversation-replies',
    body: JSON.stringify({ reply: 'yes' })
  });
  assert.equal(response.statusCode, 503);
  assert.equal(events.some(([name]) => name === 'execute'), false);
});


test('remote execution requires the exact user approve decision and prepared summary', async () => {
  const { service, events, store } = fixture();
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000024'
  });
  const current = await service.getForAgent(AGENT, intent.intentId);
  const result = await service.executeSensitiveWrite({
    agentId: AGENT, intentId: intent.intentId, approvedSummary: current.summary,
    approvalDecision: 'approve', approvalEventId: 'user-event-approve-1'
  });
  assert.equal(result.status, 'submitted');
  assert.equal(result.approvalMethod, 'authenticated_chat');
  assert.equal(events.filter(([name]) => name === 'execute').length, 1);
  assert.equal((await store.get(intent.intentId)).approvalMethod, 'authenticated_chat');
});

test('remote approve rejects changed transaction summary fields', async () => {
  const { service, events, store } = fixture();
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000025'
  });
  const current = await service.getForAgent(AGENT, intent.intentId);
  const changed = { ...current.summary, to: '0x0000000000000000000000000000000000000009' };
  await assert.rejects(() => service.executeSensitiveWrite({
    agentId: AGENT, intentId: intent.intentId, approvedSummary: changed,
    approvalDecision: 'approve', approvalEventId: 'user-event-approve-2'
  }), { statusCode: 409 });
  assert.equal((await store.get(intent.intentId)).status, 'awaiting_approval');
  assert.equal(events.some(([name]) => name === 'execute'), false);
});

test('remote execution HTTP route requires the exact user approve/decline decision', async () => {
  const { service, events } = fixture();
  const handler = createAgentTransactionHandler({ service, bearerToken: TOKEN, executeBearerToken: EXECUTE_TOKEN, agentIdentity: AGENT });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000026'
  });
  const current = await service.getForAgent(AGENT, intent.intentId);
  const path = '/v1/transaction-intents/' + intent.intentId + '/execute';
  const baseBody = { approvalDecision: 'approve', approvalEventId: 'user-event-http-1', approvedSummary: current.summary };
  const baseEvent = {
    requestContext: { http: { method: 'POST' } }, rawPath: path,
    body: JSON.stringify(baseBody)
  };
  const denied = await handler(baseEvent);
  assert.equal(denied.statusCode, 401);
  assert.equal(events.some(([name]) => name === 'execute'), false);

  const agentCredentialAttempt = await handler({
    ...baseEvent, headers: { authorization: 'Bearer ' + TOKEN }
  });
  assert.equal(agentCredentialAttempt.statusCode, 401);
  assert.equal(events.some(([name]) => name === 'execute'), false);

  const missingDecision = await handler({
    ...baseEvent, headers: { authorization: 'Bearer ' + EXECUTE_TOKEN },
    body: JSON.stringify({ approvedSummary: current.summary })
  });
  assert.equal(missingDecision.statusCode, 400);
  assert.equal(events.some(([name]) => name === 'execute'), false);

  const modified = await handler({
    ...baseEvent, headers: { authorization: 'Bearer ' + EXECUTE_TOKEN },
    body: JSON.stringify({ ...baseBody, approvedSummary: { ...current.summary, amount: '0.02' } })
  });
  assert.equal(modified.statusCode, 409);
  assert.equal(events.some(([name]) => name === 'execute'), false);

  const executed = await handler({
    ...baseEvent, headers: { authorization: 'Bearer ' + EXECUTE_TOKEN }
  });
  assert.equal(executed.statusCode, 200);
  assert.equal(JSON.parse(executed.body).data.status, 'submitted');
  assert.equal(events.filter(([name]) => name === 'execute').length, 1);
});

test('Sentinel Sensitive Write rejects a tampered stored summary even when caller mirrors it', async () => {
  const { service, store, events } = fixture();
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000027'
  });
  const record = await store.get(intent.intentId);
  record.summary.to = '0x0000000000000000000000000000000000000009';
  await store.transition(intent.intentId, 'awaiting_approval', record);
  await assert.rejects(() => service.executeSensitiveWrite({
    agentId: AGENT, intentId: intent.intentId, approvedSummary: record.summary, approvalDecision: 'approve'
  }), { statusCode: 409 });
  assert.equal((await store.get(intent.intentId)).status, 'awaiting_approval');
  assert.equal(events.some(([name]) => name === 'execute'), false);
});

test('a prepared intent remains available until the user approves or declines', async () => {
  let now = 1_800_000_000_000;
  const { service, store, events } = fixture({ clock: () => now });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000028'
  });
  now += 365 * 24 * 60 * 60_000;
  const status = await service.getForAgent(AGENT, intent.intentId);
  assert.equal(status.status, 'awaiting_approval');
  assert.equal(status.expiresAt, null);
  assert.equal((await store.get(intent.intentId)).status, 'awaiting_approval');
  assert.equal(events.some(([name, reason]) => name === 'release' && reason === 'expired'), false);
});


test('EIP-191 owner approval refuses a tampered display summary before signature verification', async () => {
  let verificationCalls = 0;
  const { service, store, events } = fixture({
    verifyApproval: async () => { verificationCalls += 1; return true; }
  });
  const intent = await service.createIntent({
    agentId: AGENT, request: REQUEST, idempotencyKey: 'req-000000000000029'
  });
  const record = await store.get(intent.intentId);
  record.summary.amount = '0.99';
  await store.transition(intent.intentId, 'awaiting_approval', record);
  await assert.rejects(() => service.decide({
    ownerIdentity: OWNER,
    intentId: intent.intentId,
    decision: 'approve',
    approvalProof: 'valid-proof-approve'
  }), { statusCode: 409 });
  assert.equal(verificationCalls, 0);
  assert.equal((await store.get(intent.intentId)).status, 'tampered');
  assert.ok(events.some(([name, reason]) => name === 'release' && reason === 'summary-integrity-failure'));
  assert.equal(events.some(([name]) => name === 'execute'), false);
});


test('transaction intent input rejects API-key and passphrase aliases', async () => {
 const {service}=fixture();
 for(const [field,value]of [['apiKey','not-to-store'],['passphrase','not-to-store'],['provider_credentials','not-to-store']]){
  const request={...REQUEST,metadata:{[field]:value}};
  await assert.rejects(()=>service.createIntent({agentId:AGENT,request,idempotencyKey:'req-secret-field-'+field.padEnd(12,'x')}),/Secret-bearing fields/);
 }
});
