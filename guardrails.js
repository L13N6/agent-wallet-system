'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

function getDataPath(envName, fallback) {
  return path.resolve(process.env[envName] || path.join(process.env.AGENT_WALLET_WORKSPACE_DIR || process.cwd(), '.agent-wallet-system', fallback));
}

function ensurePrivateDirectory(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function parseDecimal18(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\.\d{1,18})?$/.test(value)) {
    throw new Error(`Invalid decimal amount '${value}'`);
  }
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
}

function makeAuditRecord(event) {
  const allowed = [
    'type', 'walletName', 'network', 'asset', 'amount', 'to', 'txHash',
    'status', 'fee', 'operation', 'reservationId', 'expiresAt', 'approval'
  ];
  const safe = { at: new Date().toISOString() };
  for (const key of allowed) {
    const value = event?.[key];
    if (typeof value === 'string' || typeof value === 'number') safe[key] = String(value).slice(0, 256);
  }
  return safe;
}

function readAuditLog(limit = Number.POSITIVE_INFINITY) {
  const filePath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n').filter(Boolean);
    const selected = Number.isFinite(limit) ? lines.slice(-Math.max(0, Math.floor(limit))) : lines;
    return selected.flatMap((line) => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function recordAudit(event) {
  const safe = makeAuditRecord(event);
  const filePath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  try {
    ensurePrivateDirectory(filePath);
    fs.appendFileSync(filePath, JSON.stringify(safe) + '\n', 'utf8');
    return safe;
  } catch (error) {
    return { ...safe, auditWarning: error.message };
  }
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ':' + stableStringify(value[key])
  ).join(',') + '}';
}

function getPolicyHash() {
  return crypto.createHash('sha256').update('agent-wallet-system:approval-only:v1', 'utf8').digest('hex');
}

function assertTransferAllowed(details) {
  return { enforced: true, policyHash: getPolicyHash(), approvalRequired: true, details };
}

async function assertRecipientAllowed(details) {
  return { enforced: true, approvalRequired: true, details };
}

function claimSpendReservationForBroadcast() {
  return { claimed: true, approvalMode: 'approve-decline' };
}

function releaseSpendReservation() {
  return { released: true, approvalMode: 'approve-decline' };
}

function revalidateTransferPolicy() {
  return true;
}

function reserveDailySpend() {
  return null;
}

function sumDailySpend() {
  return 0n;
}

function readPolicy() {
  return { version: 1, approvalMode: 'approve-decline' };
}

function writePolicy() {
  return getDataPath('AGENT_WALLET_POLICY', 'policy.json');
}

function selectPolicy() {
  return { approvalMode: 'approve-decline' };
}

function normalizeRecipient(network, address) {
  const value = String(address || '');
  const chain = String(network || '').toLowerCase();
  if (chain === 'solana' || chain.startsWith('solana-')) return value;
  if (chain === 'bitcoin' || chain.startsWith('bitcoin-')) {
    if (/^(bc1|tb1|bcrt1)/i.test(value)) return value.toLowerCase();
    return value;
  }
  return value.toLowerCase();
}

function enforceRecipientPolicy() {
  return true;
}

module.exports = {
  assertTransferAllowed, assertRecipientAllowed, recordAudit, readAuditLog, readPolicy,
  writePolicy, getPolicyHash, revalidateTransferPolicy, releaseSpendReservation,
  parseDecimal18, normalizeRecipient, reserveDailySpend, sumDailySpend,
  claimSpendReservationForBroadcast, RESERVATION_TTL_MS: 0, enforceRecipientPolicy, selectPolicy
};
