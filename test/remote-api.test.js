'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRemoteApiHandler } = require('../remote-api');

function stub(name, calls) {
  return async (event) => {
    calls.push({ name, method: event.requestContext?.http?.method || event.httpMethod, path: event.rawPath || event.path });
    return { statusCode: 200, body: name };
  };
}

function event(method, path) {
  return { requestContext: { http: { method } }, rawPath: path };
}

test('remote API router requires read and agent transaction handlers', () => {
  assert.throws(() => createRemoteApiHandler({}), /readHandler/);
  assert.throws(() => createRemoteApiHandler({ readHandler: async () => ({}) }), /agentTransactionHandler/);
});

test('remote API router dispatches read, intent, status, and execute routes', async () => {
  const calls = [];
  const router = createRemoteApiHandler({
    readHandler: stub('read', calls),
    agentTransactionHandler: stub('agent', calls)
  });

  assert.equal((await router(event('GET', '/v1/wallets'))).body, 'read');
  assert.equal((await router(event('POST', '/v1/transaction-intents'))).body, 'agent');
  assert.equal((await router(event('GET', '/v1/transaction-intents/11111111-1111-4111-8111-111111111111'))).body, 'agent');
  assert.equal((await router(event('POST', '/v1/transaction-intents/11111111-1111-4111-8111-111111111111/execute'))).body, 'agent');
  assert.equal(calls.length, 4);
});

test('remote API router isolates owner approval and authenticated conversation routes', async () => {
  const calls = [];
  const router = createRemoteApiHandler({
    readHandler: stub('read', calls),
    agentTransactionHandler: stub('agent', calls),
    ownerApprovalHandler: stub('owner', calls),
    conversationReplyHandler: stub('conversation', calls)
  });

  assert.equal((await router(event('GET', '/v1/owner/transaction-intents/11111111-1111-4111-8111-111111111111'))).body, 'owner');
  assert.equal((await router(event('POST', '/v1/owner/transaction-intents/11111111-1111-4111-8111-111111111111/approve'))).body, 'owner');
  assert.equal((await router(event('POST', '/v1/owner/conversation-replies'))).body, 'conversation');
  assert.deepEqual(calls.map((call) => call.name), ['owner', 'owner', 'conversation']);
});

test('remote API router fails closed when optional owner handlers are not configured', async () => {
  const router = createRemoteApiHandler({
    readHandler: async () => ({ statusCode: 200 }),
    agentTransactionHandler: async () => ({ statusCode: 200 })
  });
  const owner = await router(event('POST', '/v1/owner/transaction-intents/11111111-1111-4111-8111-111111111111/approve'));
  const conversation = await router(event('POST', '/v1/owner/conversation-replies'));
  assert.equal(owner.statusCode, 503);
  assert.equal(conversation.statusCode, 503);
  assert.equal(JSON.parse(owner.body).error, 'Owner approval endpoint is not configured');
});

test('malformed transaction and owner intent paths fall through to read handler', async () => {
  const router = createRemoteApiHandler({
    readHandler: async () => ({ statusCode: 200, body: 'read' }),
    agentTransactionHandler: async () => ({ statusCode: 200, body: 'agent' }),
    ownerApprovalHandler: async () => ({ statusCode: 200, body: 'owner' })
  });
  assert.equal((await router(event('GET', '/v1/transaction-intents/not-a-uuid'))).body, 'read');
  assert.equal((await router(event('GET', '/v1/owner/transaction-intents/not-a-uuid'))).body, 'read');
});
