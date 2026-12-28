'use strict';

const crypto = require('crypto');
const { IntentError } = require('./transaction-intents');
const { registerHandlerCredentials } = require('./auth-credentials');

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return entry && typeof entry[1] === 'string' ? entry[1] : '';
}

function methodOf(event) {
  return String(event?.requestContext?.http?.method || event?.httpMethod || '').toUpperCase();
}

function pathOf(event) {
  return String(event?.rawPath || event?.path || '/').split('?')[0];
}

function parseBody(event) {
  if (typeof event?.body !== 'string' || event.body.length === 0 || event.body.length > 16_384) {
    throw new IntentError(400, 'A JSON request body is required and must be at most 16 KiB');
  }
  let value;
  try {
    value = JSON.parse(event.body);
  } catch (_) {
    throw new IntentError(400, 'Invalid JSON request body');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new IntentError(400, 'JSON request body must be an object');
  }
  return value;
}

function json(statusCode, payload, extra = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...extra
    },
    body: JSON.stringify({ data: payload }, (_key, value) => typeof value === 'bigint' ? value.toString() : value)
  };
}

function errorJson(error) {
  const status = error instanceof IntentError ? error.statusCode : 500;
  const message = status >= 500 ? 'Internal server error' : error.message;
  return json(status, { error: message });
}

function createAgentTransactionHandler({ service, bearerToken, executeBearerToken, agentIdentity }) {
  if (!service || typeof service.createIntent !== 'function' || typeof service.getForAgent !== 'function') {
    throw new TypeError('A transaction intent service is required');
  }
  if (typeof bearerToken !== 'string' || Buffer.byteLength(bearerToken, 'utf8') < 32) {
    throw new TypeError('bearerToken must contain at least 32 UTF-8 bytes');
  }
  if (typeof executeBearerToken !== 'string' || Buffer.byteLength(executeBearerToken, 'utf8') < 32) {
    throw new TypeError('executeBearerToken must contain at least 32 UTF-8 bytes');
  }
  const expectedAgent = crypto.createHash('sha256').update(bearerToken, 'utf8').digest();
  const expectedExecute = crypto.createHash('sha256').update(executeBearerToken, 'utf8').digest();
  if (crypto.timingSafeEqual(expectedAgent, expectedExecute)) {
    throw new TypeError('Agent and execution credentials must be different');
  }
  if (typeof agentIdentity !== 'string' || agentIdentity.length < 1 || agentIdentity.length > 128) {
    throw new TypeError('agentIdentity must be configured by the trusted backend');
  }

  const handler = async function agentTransactionHandler(event = {}) {
    const method = methodOf(event);
    const path = pathOf(event);
    const executeSensitive = /^\/v1\/transaction-intents\/([0-9a-f-]{36})\/execute$/.exec(path);
    const match = /^Bearer\s+([^\s]+)$/i.exec(getHeader(event.headers, 'authorization'));
    const supplied = crypto.createHash('sha256').update(match ? match[1] : '', 'utf8').digest();
    const expected = executeSensitive ? expectedExecute : expectedAgent;
    if (!crypto.timingSafeEqual(expected, supplied)) {
      return json(401, { error: 'Unauthorized' }, { 'www-authenticate': 'Bearer' });
    }

    try {
      if (executeSensitive) {
        if (method !== 'POST') return json(404, { error: 'Resource not found' });
        const body = parseBody(event);
        if (!['approve', 'decline'].includes(body.approvalDecision) ||
            typeof body.approvalEventId !== 'string' || !body.approvalEventId) {
          throw new IntentError(400, 'The current user approvalDecision must be approve or decline');
        }
        if (body.approvalDecision === 'approve' &&
            (!body.approvedSummary || typeof body.approvedSummary !== 'object' || Array.isArray(body.approvedSummary))) {
          throw new IntentError(400, 'The exact prepared summary is required when the user approves');
        }
        const allowedKeys = body.approvalDecision === 'approve'
          ? ['approvalDecision', 'approvalEventId', 'approvedSummary']
          : ['approvalDecision', 'approvalEventId'];
        if (Object.keys(body).some((key) => !allowedKeys.includes(key))) {
          throw new IntentError(400, 'Only the approval decision, approval event ID, and approved summary are accepted');
        }
        const result = await service.executeSensitiveWrite({
          agentId: agentIdentity,
          intentId: executeSensitive[1],
          approvalDecision: body.approvalDecision,
          approvalEventId: body.approvalEventId,
          approvedSummary: body.approvedSummary
        });
        return json(result.status === 'execution_unknown' ? 202 : 200, result);
      }
      if (method === 'POST' && path === '/v1/transaction-intents') {
        const request = parseBody(event);
        const idempotencyKey = getHeader(event.headers, 'idempotency-key');
        const intent = await service.createIntent({ agentId: agentIdentity, request, idempotencyKey });
        return json(201, intent);
      }
      const get = /^\/v1\/transaction-intents\/([0-9a-f-]{36})$/.exec(path);
      if (method === 'GET' && get) {
        if (event.body) throw new IntentError(400, 'GET request bodies are not accepted');
        const intent = await service.getForAgent(agentIdentity, get[1]);
        return json(200, intent);
      }
      return json(404, { error: 'Resource not found' });
    } catch (error) {
      return errorJson(error);
    }
  };
  return registerHandlerCredentials(handler, { agent: bearerToken, execute: executeBearerToken });
}
function createConversationReplyHandler({ service }) {
  if (!service || typeof service.decideFromConversationReply !== 'function') {
    throw new TypeError('A transaction intent service with authenticated conversation support is required');
  }

  return async function conversationReplyHandler(event = {}) {
    if (methodOf(event) !== 'POST' || pathOf(event) !== '/v1/owner/conversation-replies') {
      return json(404, { error: 'Resource not found' });
    }
    if (typeof event.body !== 'string' || event.body.length === 0 ||
        Buffer.byteLength(event.body, 'utf8') > 16_384) {
      return json(400, { error: 'A raw authenticated platform event is required and must be at most 16 KiB' });
    }
    try {
      const result = await service.decideFromConversationReply({ event });
      return json(result.replyStatus === 'unclear' ? 202 : 200, result);
    } catch (error) {
      return errorJson(error);
    }
  };
}

function createOwnerApprovalHandler({ service, authenticateOwner }) {
  if (!service || typeof service.decide !== 'function' || typeof service.getForOwner !== 'function') {
    throw new TypeError('A transaction intent service is required');
  }
  if (typeof authenticateOwner !== 'function') {
    throw new TypeError('authenticateOwner callback is required; agent bearer tokens are not owner authentication');
  }

  return async function ownerApprovalHandler(event = {}) {
    let identity;
    try {
      identity = await authenticateOwner(event);
    } catch (_) {
      return json(401, { error: 'Owner authentication required' });
    }
    if (!identity || typeof identity.ownerId !== 'string' || !identity.ownerId) {
      return json(401, { error: 'Owner authentication required' });
    }

    const path = pathOf(event);
    const get = /^\/v1\/owner\/transaction-intents\/([0-9a-f-]{36})$/.exec(path);
    const decision = /^\/v1\/owner\/transaction-intents\/([0-9a-f-]{36})\/(approve|decline)$/.exec(path);
    try {
      if (methodOf(event) === 'GET' && get) {
        if (event.body) throw new IntentError(400, 'GET request bodies are not accepted');
        return json(200, await service.getForOwner(identity.ownerId, get[1]));
      }
      if (methodOf(event) === 'POST' && decision) {
        const body = parseBody(event);
        if (Object.keys(body).length !== 1 || typeof body.approvalProof !== 'string') {
          throw new IntentError(400, 'Only an approvalProof field is accepted');
        }
        const result = await service.decide({
          ownerIdentity: identity.ownerId,
          intentId: decision[1],
          decision: decision[2],
          approvalProof: body.approvalProof
        });
        return json(200, result);
      }
      return json(404, { error: 'Resource not found' });
    } catch (error) {
      return errorJson(error);
    }
  };
}

module.exports = { createAgentTransactionHandler, createOwnerApprovalHandler, createConversationReplyHandler };
