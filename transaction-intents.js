'use strict';

const crypto = require('crypto');
const { ethers } = require('ethers');

const INTENT_TTL_MIN_MS = 60_000;
const INTENT_TTL_MAX_MS = 15 * 60_000;
const SECRET_FIELDS = new Set([
  'privatekey', 'secretkey', 'mnemonic', 'seed', 'seedphrase', 'password',
  'walletsecret', 'encryptedstore', 'ciphertext', 'keystore', 'rawtransaction',
  'signedtransaction'
]);

class IntentError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonicalize(value[key])).join(',') + '}';
}

function digest(value) {
  return crypto.createHash('sha256').update(canonicalize(value), 'utf8').digest('hex');
}

function normalizeFieldName(name) {
  return String(name).replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function assertNoSecretFields(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    throw new IntentError(400, 'Binary and secret material are not accepted');
  }
  if (seen.has(value)) throw new IntentError(400, 'Circular data is not accepted');
  seen.add(value);
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_FIELDS.has(normalizeFieldName(key))) {
      throw new IntentError(400, 'Secret-bearing fields are not accepted');
    }
    assertNoSecretFields(child, seen);
  }
  seen.delete(value);
}

function cloneJson(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    throw new IntentError(400, 'Request must contain valid JSON data');
  }
}

function validateIdentity(value, label) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128 || /[\r\n]/.test(value)) {
    throw new TypeError(label + ' must be a non-empty string of at most 128 characters');
  }
  return value;
}

function createEvmApprovalVerifier({ resolveOwnerAddress }) {
  if (typeof resolveOwnerAddress !== 'function') {
    throw new TypeError('resolveOwnerAddress callback is required');
  }
  return async function verifyEvmOwnerApproval({ ownerIdentity, approvalMessage, approvalProof }) {
    if (!approvalMessage || !['approve', 'decline'].includes(approvalMessage.decision) ||
        typeof approvalProof !== 'string') return false;
    try {
      const expectedAddress = await resolveOwnerAddress(ownerIdentity);
      if (!ethers.isAddress(expectedAddress)) return false;
      const recoveredAddress = ethers.verifyMessage(canonicalize(approvalMessage), approvalProof);
      return ethers.getAddress(recoveredAddress) === ethers.getAddress(expectedAddress);
    } catch (_) {
      return false;
    }
  };
}

function parseConversationDecision(reply) {
  if (typeof reply !== 'string' || reply.length === 0 || reply.length > 256) return null;
  const normalized = reply.toLowerCase().trim()
    .replace(/^[\s"'\x60.,!?;:]+|[\s"'\x60.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
  const approvals = new Set(['approve', 'approved', 'yes', 'ya', 'iya', 'setuju', 'ok', 'okay', 'oke', 'lanjut', 'lanjutkan']);
  const declines = new Set(['decline', 'declined', 'reject', 'no', 'tidak', 'nggak', 'enggak', 'batal', 'cancel']);
  if (approvals.has(normalized)) return 'approve';
  if (declines.has(normalized)) return 'decline';
  return null;
}

function publicIntent(intent) {
  return {
    intentId: intent.intentId,
    status: intent.status,
    summary: intent.summary,
    payloadHash: intent.payloadHash,
    policyHash: intent.policyHash || null,
    summaryHash: intent.summaryHash || null,
    approvalHash: intent.approvalHash || null,
    createdAt: intent.createdAt,
    expiresAt: intent.expiresAt,
    updatedAt: intent.updatedAt,
    transaction: intent.transactionResult || null,
    approvalMethod: intent.approvalMethod || null,
    decidedAt: intent.decidedAt || null,
    failure: intent.failure || null
  };
}

function createMemoryIntentStore() {
  const records = new Map();
  const idempotency = new Map();
  function idemKey(actorId, key) {
    return actorId + ':' + key;
  }
  return Object.freeze({
    async get(intentId) {
      const item = records.get(intentId);
      return item ? cloneJson(item) : null;
    },
    async getByIdempotency(actorId, key) {
      const intentId = idempotency.get(idemKey(actorId, key));
      return intentId ? this.get(intentId) : null;
    },
    async create(intent, key) {
      const lookup = idemKey(intent.agentId, key);
      if (records.has(intent.intentId)) throw new Error('Duplicate transaction intent ID');
      if (idempotency.has(lookup)) return { created: false, intent: await this.get(idempotency.get(lookup)) };
      records.set(intent.intentId, cloneJson(intent));
      idempotency.set(lookup, intent.intentId);
      return { created: true, intent: cloneJson(intent) };
    },
    async transition(intentId, expectedStatus, nextIntent) {
      const current = records.get(intentId);
      if (!current || current.status !== expectedStatus) return false;
      records.set(intentId, cloneJson(nextIntent));
      return true;
    }
  });
}

function createDynamoDbIntentStore({ client, commands, tableName }) {
  if (!client || typeof client.send !== 'function') throw new TypeError('DynamoDB client with send() is required');
  if (!commands || !commands.GetCommand || !commands.TransactWriteCommand || !commands.UpdateCommand) {
    throw new TypeError('DynamoDB GetCommand, TransactWriteCommand and UpdateCommand constructors are required');
  }
  if (typeof tableName !== 'string' || tableName.length < 3 || tableName.length > 255) {
    throw new TypeError('A valid DynamoDB table name is required');
  }

  const keyHash = (value) => crypto.createHash('sha256').update(value, 'utf8').digest('hex');

  async function getItem(pk) {
    const result = await client.send(new commands.GetCommand({
      TableName: tableName,
      Key: { pk, sk: 'META' },
      ConsistentRead: true
    }));
    return result.Item || null;
  }

  async function get(intentId) {
    const item = await getItem('INTENT#' + intentId);
    return item?.record ? item.record : null;
  }

  async function getByIdempotency(agentId, idempotencyKey) {
    const pk = 'IDEMP#' + keyHash(agentId) + '#' + keyHash(idempotencyKey);
    const item = await getItem(pk);
    return item?.intentId ? get(item.intentId) : null;
  }

  async function create(intent, idempotencyKey) {
    const intentPk = 'INTENT#' + intent.intentId;
    const idemPk = 'IDEMP#' + keyHash(intent.agentId) + '#' + keyHash(idempotencyKey);
    const now = Math.floor(Date.now() / 1000);
    const ttl = Math.floor(Number(intent.expiresAt) / 1000) + 24 * 60 * 60;

    try {
      await client.send(new commands.TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: tableName,
              Item: {
                pk: intentPk, sk: 'META', status: intent.status,
                updatedAt: intent.updatedAt, expiresAt: intent.expiresAt,
                ttl, record: intent
              },
              ConditionExpression: 'attribute_not_exists(pk)'
            }
          },
          {
            Put: {
              TableName: tableName,
              Item: {
                pk: idemPk, sk: 'META', intentId: intent.intentId,
                createdAt: intent.createdAt, ttl
              },
              ConditionExpression: 'attribute_not_exists(pk)'
            }
          }
        ]
      }));
      return { created: true, intent };
    } catch (error) {
      const name = error?.name || error?.Code;
      if (name !== 'TransactionCanceledException' && name !== 'ConditionalCheckFailedException') throw error;
      const existing = await getByIdempotency(intent.agentId, idempotencyKey);
      if (existing) return { created: false, intent: existing };
      throw error;
    }
  }

  async function transition(intentId, expectedStatus, nextIntent) {
    try {
      await client.send(new commands.UpdateCommand({
        TableName: tableName,
        Key: { pk: 'INTENT#' + intentId, sk: 'META' },
        UpdateExpression: 'SET #status = :nextStatus, #updatedAt = :updatedAt, #record = :record',
        ConditionExpression: '#status = :expectedStatus',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#updatedAt': 'updatedAt',
          '#record': 'record'
        },
        ExpressionAttributeValues: {
          ':expectedStatus': expectedStatus,
          ':nextStatus': nextIntent.status,
          ':updatedAt': nextIntent.updatedAt,
          ':record': nextIntent
        }
      }));
      return true;
    } catch (error) {
      const name = error?.name || error?.Code;
      if (name === 'ConditionalCheckFailedException') return false;
      throw error;
    }
  }

  return Object.freeze({ get, getByIdempotency, create, transition });
}

function createTransactionIntentService({
  store,
  ownerId,
  prepare,
  execute,
  verifyApproval,
  revalidatePolicy,
  releaseReservations,
  authenticateConversationReply,
  clock = Date.now,
  idGenerator = crypto.randomUUID,
  ttlMs = 5 * 60_000
}) {
  if (!store || !['get', 'getByIdempotency', 'create', 'transition'].every((name) => typeof store[name] === 'function')) {
    throw new TypeError('A durable intent store implementing get/getByIdempotency/create/transition is required');
  }
  validateIdentity(ownerId, 'ownerId');
  for (const [name, fn] of Object.entries({ prepare, execute, verifyApproval, revalidatePolicy, releaseReservations })) {
    if (typeof fn !== 'function') throw new TypeError(name + ' callback is required');
  }
  if (authenticateConversationReply !== undefined && typeof authenticateConversationReply !== 'function') {
    throw new TypeError('authenticateConversationReply must be a function when provided');
  }
  if (!Number.isInteger(ttlMs) || ttlMs < INTENT_TTL_MIN_MS || ttlMs > INTENT_TTL_MAX_MS) {
    throw new TypeError('ttlMs must be between 60 seconds and 15 minutes');
  }

  async function createIntent({ agentId, request, idempotencyKey }) {
    validateIdentity(agentId, 'agentId');
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      throw new IntentError(400, 'A 16-128 character idempotency key is required');
    }
    assertNoSecretFields(request);
    const safeRequest = cloneJson(request);
    const requestHash = digest(safeRequest);
    const existing = await store.getByIdempotency(agentId, idempotencyKey);
    if (existing) {
      if (existing.requestHash !== requestHash) throw new IntentError(409, 'Idempotency key was already used for a different transaction request');
      return publicIntent(existing);
    }

    const prepared = await prepare({ agentId, ownerId, request: safeRequest });
    let executionPayload;
    let summary;
    try {
      if (!prepared || typeof prepared !== 'object' || !prepared.executionPayload || !prepared.summary) {
        throw new Error('Transaction preparation must return summary and executionPayload');
      }
      assertNoSecretFields(prepared);
      if (prepared.policyEnforced !== true) {
        throw new IntentError(403, 'Transaction preparation did not confirm that wallet policy was enforced');
      }
      if (typeof prepared.policyHash !== 'string' || !/^[a-f0-9]{64}$/.test(prepared.policyHash)) {
        throw new Error('Transaction preparation must return a SHA-256 policyHash');
      }
      executionPayload = cloneJson(prepared.executionPayload);
      summary = cloneJson(prepared.summary);
    } catch (error) {
      if (prepared?.executionPayload) {
        await releaseReservations({ intentId: null, executionPayload: prepared.executionPayload, reason: 'invalid-prepared-transaction' });
      }
      throw error;
    }
    const now = Number(clock());
    const payloadHash = digest(executionPayload);
    const summaryHash = digest(summary);
    const approvalHash = digest({ payloadHash, summaryHash });
    const intent = {
      intentId: idGenerator(),
      agentId,
      ownerId,
      status: 'awaiting_approval',
      requestHash,
      payloadHash,
      summaryHash,
      approvalHash,
      policyHash: prepared.policyHash,
      approvalNonce: crypto.randomBytes(32).toString('base64url'),
      executionPayload,
      summary,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      expiresAt: now + ttlMs
    };
    let created;
    try {
      created = await store.create(intent, idempotencyKey);
    } catch (error) {
      // A timed-out conditional write may have committed. Never release until a consistent
      // idempotency lookup proves that no persisted intent owns this reservation.
      const persisted = await store.getByIdempotency(agentId, idempotencyKey);
      if (persisted) {
        await releaseReservations({ intentId: intent.intentId, executionPayload, reason: 'idempotency-race-loser' });
        if (persisted.requestHash !== requestHash) {
          throw new IntentError(409, 'Idempotency key was already used for a different transaction request');
        }
        return publicIntent(persisted);
      }
      await releaseReservations({ intentId: intent.intentId, executionPayload, reason: 'intent-persistence-failed' });
      throw error;
    }
    if (!created.created) {
      await releaseReservations({ intentId: intent.intentId, executionPayload, reason: 'idempotency-replay-loser' });
      if (created.intent.requestHash !== requestHash) throw new IntentError(409, 'Idempotency key was already used for a different transaction request');
      return publicIntent(created.intent);
    }
    return publicIntent(intent);
  }

  async function getForAgent(agentId, intentId) {
    validateIdentity(agentId, 'agentId');
    let intent = await store.get(intentId);
    if (!intent || intent.agentId !== agentId) throw new IntentError(404, 'Transaction intent not found');
    if (intent.status === 'awaiting_approval' && Number(intent.expiresAt) <= Number(clock())) {
      intent = await transition(intent, 'awaiting_approval', 'expired');
      await release(intent, 'expired');
    }
    return publicIntent(intent);
  }

  async function getForOwner(ownerIdentity, intentId) {
    if (ownerIdentity !== ownerId) throw new IntentError(404, 'Transaction intent not found');
    const intent = await store.get(intentId);
    if (!intent || intent.ownerId !== ownerId) throw new IntentError(404, 'Transaction intent not found');
    return {
      ...publicIntent(intent),
      approval: {
        messages: {
          approve: {
            domain: 'Agent Wallet System',
            purpose: 'Approve exactly one prepared wallet transaction',
            decision: 'approve',
            intentId: intent.intentId,
            payloadHash: intent.payloadHash,
            summaryHash: intent.summaryHash,
            approvalHash: intent.approvalHash,
            policyHash: intent.policyHash,
            nonce: intent.approvalNonce,
            ownerId: intent.ownerId,
            expiresAt: intent.expiresAt
          },
          decline: {
            domain: 'Agent Wallet System',
            purpose: 'Decline exactly one prepared wallet transaction',
            decision: 'decline',
            intentId: intent.intentId,
            payloadHash: intent.payloadHash,
            summaryHash: intent.summaryHash,
            approvalHash: intent.approvalHash,
            policyHash: intent.policyHash,
            nonce: intent.approvalNonce,
            ownerId: intent.ownerId,
            expiresAt: intent.expiresAt
          }
        }
      }
    };
  }

  async function transition(intent, expected, nextStatus, extra = {}) {
    const updated = {
      ...intent,
      ...extra,
      status: nextStatus,
      updatedAt: new Date(Number(clock())).toISOString()
    };
    if (!(await store.transition(intent.intentId, expected, updated))) {
      throw new IntentError(409, 'Transaction intent has already changed state');
    }
    return updated;
  }

  async function release(intent, reason) {
    await releaseReservations({
      intentId: intent.intentId,
      executionPayload: intent.executionPayload,
      reason
    });
  }

  async function completeDecision({ ownerIdentity, intentId, decision, approvalProof, approvalMethod, approvalEventId }) {
    if (ownerIdentity !== ownerId) throw new IntentError(403, 'Owner authentication required');
    if (!['approve', 'decline'].includes(decision)) throw new IntentError(400, 'Decision must be approve or decline');
    if (!['wallet_signature', 'authenticated_chat', 'runtime_sensitive_write_gate_unverified'].includes(approvalMethod)) {
      throw new IntentError(403, 'A verified owner approval method is required');
    }
    if (approvalMethod === 'wallet_signature' &&
        (typeof approvalProof !== 'string' || approvalProof.length < 16 || approvalProof.length > 4096)) {
      throw new IntentError(400, 'A valid owner approval proof is required');
    }
    if (approvalMethod === 'authenticated_chat' &&
        (typeof approvalEventId !== 'string' || approvalEventId.length < 1 || approvalEventId.length > 256)) {
      throw new IntentError(403, 'A verified conversation event ID is required');
    }
    let intent = await store.get(intentId);
    if (!intent || intent.ownerId !== ownerId) throw new IntentError(404, 'Transaction intent not found');
    const now = Number(clock());
    if (intent.status !== 'awaiting_approval') throw new IntentError(409, 'Transaction intent is not awaiting approval');
    if (Number(intent.expiresAt) <= now) {
      intent = await transition(intent, 'awaiting_approval', 'expired');
      await release(intent, 'expired');
      throw new IntentError(410, 'Transaction intent expired; nothing was signed or broadcast');
    }
    if (digest(intent.executionPayload) !== intent.payloadHash) {
      await transition(intent, 'awaiting_approval', 'tampered');
      await release(intent, 'payload-integrity-failure');
      throw new IntentError(409, 'Transaction intent integrity check failed');
    }
    if (typeof intent.summaryHash !== 'string' || typeof intent.approvalHash !== 'string' ||
        digest(intent.summary) !== intent.summaryHash ||
        digest({ payloadHash: intent.payloadHash, summaryHash: intent.summaryHash }) !== intent.approvalHash) {
      await transition(intent, 'awaiting_approval', 'tampered');
      await release(intent, 'summary-integrity-failure');
      throw new IntentError(409, 'Transaction intent summary integrity check failed');
    }

    const approvalMessage = {
      domain: 'Agent Wallet System',
      purpose: decision === 'approve'
        ? 'Approve exactly one prepared wallet transaction'
        : 'Decline exactly one prepared wallet transaction',
      decision,
      intentId: intent.intentId,
      payloadHash: intent.payloadHash,
      summaryHash: intent.summaryHash,
      approvalHash: intent.approvalHash,
      policyHash: intent.policyHash,
      nonce: intent.approvalNonce,
      ownerId: intent.ownerId,
      expiresAt: intent.expiresAt
    };
    if (approvalMethod === 'wallet_signature') {
      const verified = await verifyApproval({ ownerIdentity, approvalMessage, approvalProof });
      if (verified !== true) throw new IntentError(403, 'Owner approval proof is invalid');
    }

    if (decision === 'decline') {
      intent = await transition(intent, 'awaiting_approval', 'declined', {
        decidedAt: new Date(now).toISOString(),
        approvalMethod,
        ...(approvalEventId ? { approvalEventId } : {})
      });
      await release(intent, 'owner-declined');
      return publicIntent(intent);
    }

    intent = await transition(intent, 'awaiting_approval', 'approved', {
      decidedAt: new Date(now).toISOString(),
      approvalMethod,
      ...(approvalEventId ? { approvalEventId } : {})
    });
    let policyValid = false;
    try {
      policyValid = await revalidatePolicy({
        intentId: intent.intentId,
        executionPayload: intent.executionPayload,
        policyHash: intent.policyHash,
        ownerId: intent.ownerId
      }) === true;
    } catch (_) {
      policyValid = false;
    }
    if (!policyValid) {
      intent = await transition(intent, 'approved', 'policy_blocked', { failure: 'Wallet policy changed or could not be revalidated' });
      await release(intent, 'policy-revalidation-failed');
      throw new IntentError(403, 'Wallet policy blocked this transaction; nothing was signed or broadcast');
    }

    if (digest(intent.executionPayload) !== intent.payloadHash) {
      intent = await transition(intent, 'approved', 'tampered');
      await release(intent, 'payload-integrity-failure-before-execution');
      throw new IntentError(409, 'Transaction intent integrity check failed before execution');
    }
    intent = await transition(intent, 'approved', 'executing');
    let executionReturned = false;
    try {
      const transactionResult = await execute({
        intentId: intent.intentId,
        executionPayload: intent.executionPayload,
        payloadHash: intent.payloadHash,
        ownerApproval: { ...approvalMessage, approvalMethod }
      });
      executionReturned = true;
      try {
        assertNoSecretFields(transactionResult);
      } catch (_) {
        const unsafeResult = new Error('Executor returned prohibited response fields after execution was invoked');
        unsafeResult.executionOutcomeUnknown = true;
        throw unsafeResult;
      }
      const result = cloneJson(transactionResult);
      const transactionId = result && (result.txHash || result.signature || result.transactionId);
      if (!result || typeof result !== 'object' ||
          !['submitted', 'confirmed'].includes(result.status) ||
          typeof transactionId !== 'string' || transactionId.length < 8 || transactionId.length > 256) {
        const unknown = new Error('Executor did not return a verifiable transaction identifier and status');
        unknown.executionOutcomeUnknown = true;
        throw unknown;
      }
      intent = await transition(intent, 'executing', result.status, { transactionResult: result });
      return publicIntent(intent);
    } catch (error) {
      // Once the executor returned, a later persistence/serialization failure cannot
      // prove that no broadcast occurred. Unknown is safer than releasing its reservation.
      const ambiguous = executionReturned ||
        error?.broadcastAttempted !== false ||
        error?.executionOutcomeUnknown === true;
      const status = ambiguous ? 'execution_unknown' : 'failed';
      intent = await transition(intent, 'executing', status, {
        failure: ambiguous
          ? 'Broadcast outcome is unknown. Reconcile the chain before any retry.'
          : 'Execution failed before a confirmed broadcast.'
      });
      if (!ambiguous) await release(intent, 'execution-failed-before-broadcast');
      throw new IntentError(ambiguous ? 202 : 502, intent.failure);
    }
  }

  async function decide({ ownerIdentity, intentId, decision, approvalProof }) {
    return completeDecision({
      ownerIdentity, intentId, decision, approvalProof, approvalMethod: 'wallet_signature'
    });
  }

  async function executeSensitiveWrite({ agentId, intentId, approvedSummary }) {
    validateIdentity(agentId, 'agentId');
    if (!approvedSummary || typeof approvedSummary !== 'object' || Array.isArray(approvedSummary)) {
      throw new IntentError(400, 'The exact prepared transaction summary is required');
    }
    assertNoSecretFields(approvedSummary);
    const safeSummary = cloneJson(approvedSummary);
    const intent = await store.get(intentId);
    if (!intent || intent.agentId !== agentId || intent.ownerId !== ownerId) {
      throw new IntentError(404, 'Transaction intent not found');
    }
    if (typeof intent.summaryHash !== 'string' || typeof intent.approvalHash !== 'string' ||
        digest(intent.summary) !== intent.summaryHash ||
        digest({ payloadHash: intent.payloadHash, summaryHash: intent.summaryHash }) !== intent.approvalHash) {
      throw new IntentError(409, 'Prepared transaction summary integrity check failed');
    }
    if (digest(safeSummary) !== intent.summaryHash) {
      throw new IntentError(409, 'Approved transaction details do not match the prepared intent; prepare a new intent');
    }
    return completeDecision({
      ownerIdentity: ownerId,
      intentId,
      decision: 'approve',
      approvalMethod: 'runtime_sensitive_write_gate_unverified'
    });
  }

  async function decideFromConversationReply({ event }) {
    if (typeof authenticateConversationReply !== 'function') {
      throw new IntentError(503, 'Authenticated chat approval is not configured');
    }
    let context;
    try {
      context = await authenticateConversationReply(event);
    } catch (_) {
      throw new IntentError(401, 'Authenticated conversation reply required');
    }
    if (!context || typeof context !== 'object' || Array.isArray(context) ||
        typeof context.ownerId !== 'string' || typeof context.intentId !== 'string' ||
        typeof context.eventId !== 'string' || context.eventId.length < 1 ||
        context.eventId.length > 256 || typeof context.reply !== 'string' ||
        context.reply.length < 1 || context.reply.length > 256) {
      throw new IntentError(401, 'Authenticated conversation reply required');
    }
    if (context.ownerId !== ownerId) throw new IntentError(403, 'Conversation actor is not the wallet owner');

    const intentId = context.intentId;
    const decision = parseConversationDecision(context.reply);
    if (!decision) {
      let intent = await store.get(intentId);
      if (!intent || intent.ownerId !== ownerId) throw new IntentError(404, 'Transaction intent not found');
      if (intent.status !== 'awaiting_approval') throw new IntentError(409, 'Transaction intent is not awaiting approval');
      const now = Number(clock());
      if (Number(intent.expiresAt) <= now) {
        intent = await transition(intent, 'awaiting_approval', 'expired');
        await release(intent, 'expired');
        throw new IntentError(410, 'Transaction intent expired; nothing was signed or broadcast');
      }
      return {
        ...publicIntent(intent),
        replyStatus: 'unclear',
        message: 'No action taken. Reply exactly: approve, yes, ya, setuju — or decline, no, tidak, batal.'
      };
    }

    return completeDecision({
      ownerIdentity: context.ownerId,
      intentId,
      decision,
      approvalMethod: 'authenticated_chat',
      approvalEventId: context.eventId
    });
  }

  return Object.freeze({
    createIntent,
    getForAgent,
    getForOwner,
    decide,
    executeSensitiveWrite,
    decideFromConversationReply
  });
}

module.exports = {
  IntentError,
  canonicalize,
  digest,
  assertNoSecretFields,
  createMemoryIntentStore,
  createDynamoDbIntentStore,
  createTransactionIntentService,
  publicIntent,
  createEvmApprovalVerifier,
  parseConversationDecision
};
