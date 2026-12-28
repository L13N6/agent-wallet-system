'use strict';

const fs = require('fs');
const path = require('path');

function getDataPath(envName, fallback) {
  const candidate = process.env[envName]
    ? path.resolve(process.env[envName])
    : path.join(__dirname, fallback);
  const relative = path.relative(__dirname, candidate);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Wallet audit data must remain inside the Agent Wallet System skill directory');
  }
  return candidate;
}

function ensureWorkspaceDirectory(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function parseDecimal18(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\.\d{1,18})?$/.test(value)) {
    throw new Error('Invalid decimal amount: ' + value);
  }
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
}

function makeAuditRecord(event) {
  const allowed = [
    'type', 'walletName', 'network', 'asset', 'amount', 'to', 'txHash',
    'status', 'fee', 'operation', 'approval'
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
    ensureWorkspaceDirectory(filePath);
    fs.appendFileSync(filePath, JSON.stringify(safe) + '\n', 'utf8');
    return safe;
  } catch (error) {
    return { ...safe, auditWarning: error.message };
  }
}

function readAuthorizationMode() {
  return { version: 1, approvalMode: 'approve-decline' };
}

module.exports = { recordAudit, readAuditLog, parseDecimal18, readAuthorizationMode };
