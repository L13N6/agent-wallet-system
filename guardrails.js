'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function getDataPath(envName, fallback) {
  return path.resolve(process.env[envName] || path.join(os.homedir(), '.agent-wallet-system', fallback));
}

function ensurePrivateDirectory(filePath) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(dir, 0o700);
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Wallet data directory must be a real directory');
}

function parseDecimal18(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\.\d{1,18})?$/.test(value)) throw new Error(`Invalid policy amount '${value}'`);
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
}

function readAuditLog(limit = Number.POSITIVE_INFINITY) {
  const filePath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Audit log must be a regular file');
    const lines = fs.readFileSync(filePath, 'utf8').split('\n').filter(Boolean);
    const selected = Number.isFinite(limit) ? lines.slice(-Math.max(0, Math.floor(limit))) : lines;
    return selected.map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function recordAudit(event) {
  const filePath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  ensurePrivateDirectory(filePath);
  const allowed = ['type', 'walletName', 'network', 'asset', 'amount', 'to', 'txHash', 'status', 'fee', 'operation'];
  const safe = { at: new Date().toISOString() };
  for (const key of allowed) {
    const value = event?.[key];
    if (typeof value === 'string' || typeof value === 'number') safe[key] = String(value).slice(0, 256);
  }
  const noFollow = process.platform === 'win32' ? 0 : (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(filePath, fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_WRONLY | noFollow, 0o600);
  try {
    if (process.platform !== 'win32') fs.fchmodSync(fd, 0o600);
    fs.writeFileSync(fd, JSON.stringify(safe) + '\n', 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  return safe;
}

function readPolicy() {
  const filePath = getDataPath('AGENT_WALLET_POLICY', 'policy.json');
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Wallet policy must be a regular file, not a symlink');
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) throw new Error('Wallet policy permissions must be owner-only (0600)');
    const policy = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!policy || typeof policy !== 'object' || Array.isArray(policy) || (policy.version !== undefined && policy.version !== 1)) throw new Error('Unsupported wallet policy format');
    return policy;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function writePolicy(policy) {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy) || (policy.version !== undefined && policy.version !== 1)) throw new Error('Policy must be an object with supported version 1');
  const filePath = getDataPath('AGENT_WALLET_POLICY', 'policy.json');
  ensurePrivateDirectory(filePath);
  const tempPath = filePath + '.' + process.pid + '.tmp';
  const fd = fs.openSync(tempPath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify({ version: 1, default: {}, wallets: {}, ...policy }, null, 2) + '\n', 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.renameSync(tempPath, filePath);
  if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600);
  return filePath;
}

function selectPolicy(policy, walletName, network) {
  if (!policy) return null;
  const walletPolicy = policy.wallets && policy.wallets[walletName] ? policy.wallets[walletName] : {};
  const networkPolicy = walletPolicy.networks && walletPolicy.networks[network] ? walletPolicy.networks[network] : {};
  return { ...(policy.default || {}), ...walletPolicy, ...networkPolicy };
}

function normalizeRecipient(network, address) {
  const value = String(address || '');
  const chain = String(network || '').toLowerCase();
  // Base58 addresses are case-sensitive. Do not case-fold Solana or Bitcoin recipients.
  if (chain === 'solana' || chain.startsWith('solana-') ||
      chain === 'bitcoin' || chain.startsWith('bitcoin-')) return value;
  return value.toLowerCase();
}

function enforceRecipientPolicy(config, details) {
  if (config.requireRecipientWhitelist !== true) return;
  const recipient = typeof details.to === 'string' ? normalizeRecipient(details.network, details.to) : '';
  const allow = Array.isArray(config.allowedRecipients)
    ? config.allowedRecipients.map((x) => normalizeRecipient(details.network, x)) : [];
  if (!recipient || !allow.includes(recipient)) {
    recordAudit({ type: 'policy.denied', walletName: details.walletName, network: details.network, asset: details.asset, amount: details.amount, to: details.to, status: 'blocked' });
    throw new Error('Wallet policy blocked this transfer: recipient is not on the allowlist');
  }
}

async function assertRecipientAllowed(details) {
  const policy = readPolicy();
  if (!policy) return { enforced: false };
  const config = selectPolicy(policy, details.walletName, details.network) || {};
  enforceRecipientPolicy(config, details);
  return { enforced: true };
}

async function assertTransferAllowed(details) {
  const policy = readPolicy();
  if (!policy) return { enforced: false };
  const config = selectPolicy(policy, details.walletName, details.network) || {};
  if (details.skipRecipientWhitelist !== true) enforceRecipientPolicy(config, details);
  const amount = parseDecimal18(String(details.amount));
  const maxMap = config.maxPerTransaction || {};
  if (maxMap[details.asset] !== undefined && amount > parseDecimal18(String(maxMap[details.asset]))) {
    recordAudit({ type: 'policy.denied', walletName: details.walletName, network: details.network, asset: details.asset, amount: details.amount, to: details.to, status: 'blocked' });
    throw new Error(`Wallet policy blocked this transfer: exceeds maxPerTransaction for ${details.asset}`);
  }
  const dailyMap = config.dailySpendLimits || {};
  if (dailyMap[details.asset] !== undefined) {
    const start = new Date(); start.setUTCHours(0, 0, 0, 0);
    const used = readAuditLog().filter((event) =>
      ['transfer.broadcast', 'swap.broadcast', 'bridge.broadcast'].includes(event.type) && event.status !== 'failed' &&
      event.walletName === details.walletName && event.network === details.network &&
      event.asset === details.asset && Date.parse(event.at) >= start.getTime()
    ).reduce((sum, event) => sum + parseDecimal18(String(event.amount)), 0n);
    if (used + amount > parseDecimal18(String(dailyMap[details.asset]))) {
      recordAudit({ type: 'policy.denied', walletName: details.walletName, network: details.network, asset: details.asset, amount: details.amount, to: details.to, status: 'blocked' });
      throw new Error(`Wallet policy blocked this transfer: daily spend limit for ${details.asset} would be exceeded`);
    }
  }
  return { enforced: true };
}

module.exports = { assertTransferAllowed, assertRecipientAllowed, recordAudit, readAuditLog, readPolicy, writePolicy, parseDecimal18, normalizeRecipient };
