'use strict';

function methodOf(event) {
  return String(event?.requestContext?.http?.method || event?.httpMethod || '').toUpperCase();
}

function pathOf(event) {
  const raw = event?.rawPath || event?.path || '/';
  return String(raw).split('?')[0];
}

function unavailable(message) {
  return {
    statusCode: 503,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer'
    },
    body: JSON.stringify({ error: message })
  };
}

/**
 * Compose independently authenticated wallet API handlers behind one HTTPS route.
 * This router does not prove a host platform's approval decision. The host runtime
 * must enforce its required approval gate before invoking a state-changing tool.
 */
function createRemoteApiHandler({
  readHandler,
  agentTransactionHandler,
  ownerApprovalHandler,
  conversationReplyHandler
}) {
  for (const [name, handler] of Object.entries({ readHandler, agentTransactionHandler })) {
    if (typeof handler !== 'function') throw new TypeError(name + ' must be a handler function');
  }
  if (ownerApprovalHandler !== undefined && typeof ownerApprovalHandler !== 'function') {
    throw new TypeError('ownerApprovalHandler must be a handler function when provided');
  }
  if (conversationReplyHandler !== undefined && typeof conversationReplyHandler !== 'function') {
    throw new TypeError('conversationReplyHandler must be a handler function when provided');
  }

  return async function remoteApiHandler(event = {}) {
    const method = methodOf(event);
    const path = pathOf(event);

    if (path === '/v1/transaction-intents' ||
        /^\/v1\/transaction-intents\/[0-9a-f-]{36}(?:\/execute)?$/.test(path)) {
      return agentTransactionHandler(event);
    }

    if (/^\/v1\/owner\/transaction-intents\/[0-9a-f-]{36}(?:\/(?:approve|decline))?$/.test(path)) {
      return ownerApprovalHandler
        ? ownerApprovalHandler(event)
        : unavailable('Owner approval endpoint is not configured');
    }

    if (method === 'POST' && path === '/v1/owner/conversation-replies') {
      return conversationReplyHandler
        ? conversationReplyHandler(event)
        : unavailable('Authenticated conversation approval endpoint is not configured');
    }

    return readHandler(event);
  };
}

module.exports = { createRemoteApiHandler };
