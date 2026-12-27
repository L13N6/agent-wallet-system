'use strict';

const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');

function getDataPath(envName, fallback) {
  return path.resolve(process.env[envName] || path.join(os.homedir(), '.agent-wallet-system', fallback));
}

function ensurePrivateDirectory(filePath) {
  const dir = path.dirname(filePath);
  const created = fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Wallet data directory must be a real directory');
  if (process.platform !== 'win32') {
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) {
      throw new Error('Wallet data directory must be owned by the current user');
    }
    if ((stat.mode & 0o1000) !== 0) {
      throw new Error('Wallet data directory must not be a shared or sticky directory');
    }
    const mode = stat.mode & 0o777;
    if (mode !== 0o700) {
      const createdPath = typeof created === 'string' ? path.resolve(created) : null;
      if (createdPath === path.resolve(dir)) {
        fs.chmodSync(dir, 0o700);
      } else {
        throw new Error('Wallet data directory must already have owner-only permissions (0700); refusing to change an existing parent directory');
      }
    }
  }
}

function parseDecimal18(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)(\.\d{1,18})?$/.test(value)) throw new Error(`Invalid policy amount '${value}'`);
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
}

function readAuditLog(limit = Number.POSITIVE_INFINITY) {
  const filePath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  let fd;
  try {
    const noFollow = process.platform === 'win32' ? 0 : (fs.constants.O_NOFOLLOW || 0);
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | noFollow);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Audit log must be a regular file');
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) {
      throw new Error('Audit log permissions must be owner-only (0600)');
    }
    const lines = fs.readFileSync(fd, 'utf8').split('\n').filter(Boolean);
    const selected = Number.isFinite(limit) ? lines.slice(-Math.max(0, Math.floor(limit))) : lines;
    return selected.map((line, index) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error('Audit log contains a malformed entry at selected line ' + (index + 1) + '; refusing spending-policy calculation');
      }
    });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) {}
    }
  }
}

const SPEND_EVENT_TYPES = new Set(['transfer.broadcast', 'swap.broadcast', 'bridge.broadcast']);
const RESERVATION_TTL_MS = 30 * 60 * 1000;
const POLICY_LOCK_TIMEOUT_MS = 10000;

function makeAuditRecord(event) {
  const allowed = [
    'type', 'walletName', 'network', 'asset', 'amount', 'to', 'txHash',
    'status', 'fee', 'operation', 'reservationId', 'expiresAt'
  ];
  const safe = { at: new Date().toISOString() };
  for (const key of allowed) {
    const value = event?.[key];
    if (typeof value === 'string' || typeof value === 'number') safe[key] = String(value).slice(0, 256);
  }
  return safe;
}

function appendAuditUnlocked(safe) {
  const filePath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  ensurePrivateDirectory(filePath);
  const noFollow = process.platform === 'win32' ? 0 : (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(filePath, fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_WRONLY | noFollow, 0o600);
  try {
    if (process.platform !== 'win32') fs.fchmodSync(fd, 0o600);
    fs.writeFileSync(fd, JSON.stringify(safe) + '\n', 'utf8');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

function withPolicyLock(callback) {
  const auditPath = getDataPath('AGENT_WALLET_AUDIT_LOG', 'audit.log');
  ensurePrivateDirectory(auditPath);
  const lockPath = auditPath + '.policy.lock';
  const deadline = Date.now() + POLICY_LOCK_TIMEOUT_MS;
  const sleepCell = new Int32Array(new SharedArrayBuffer(4));
  let fd;
  while (!fd) {
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }), 'utf8');
      fs.fsyncSync(fd);
    } catch (error) {
      if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} fd = undefined; }
      if (error.code !== 'EEXIST') throw error;
      try {
        const stat = fs.lstatSync(lockPath);
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Wallet policy lock must be a regular file');
        const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        let alive = true;
        try { process.kill(Number(lock.pid), 0); }
        catch (probeError) { alive = probeError.code === 'EPERM'; }
        if (!alive && Date.now() - Number(lock.createdAt || 0) > 1000) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch (lockError) {
        if (lockError.code === 'ENOENT') continue;
        if (lockError.code !== undefined) throw lockError;
      }
      if (Date.now() >= deadline) throw new Error('Wallet policy is busy in another process; refusing to bypass the spending limit');
      Atomics.wait(sleepCell, 0, 0, 20);
    }
  }
  try { return callback(); }
  finally {
    try { fs.closeSync(fd); } catch (_) {}
    try { fs.unlinkSync(lockPath); } catch (_) {}
  }
}

function sameSpendKey(left, right) {
  return left.walletName === right.walletName &&
    left.network === right.network && left.asset === right.asset;
}

function sumDailySpend(history, details, startMs, now) {
  const broadcasts = history.filter((event) =>
    SPEND_EVENT_TYPES.has(event.type) && event.status !== 'failed' &&
    sameSpendKey(event, details) && Date.parse(event.at) >= startMs
  );
  const used = broadcasts.reduce((sum, event) => sum + parseDecimal18(String(event.amount)), 0n);
  const committed = new Set(history.filter((event) =>
    SPEND_EVENT_TYPES.has(event.type) && event.status !== 'failed' &&
    sameSpendKey(event, details) && event.reservationId
  ).map((event) => event.reservationId));
  const claimed = history.filter((event) =>
    event.type === 'spend.broadcast-claimed' && sameSpendKey(event, details) &&
    Date.parse(event.at) >= startMs && Date.parse(event.at) <= now &&
    event.reservationId && !committed.has(event.reservationId)
  );
  const claimedIds = new Set(claimed.map((event) => event.reservationId));
  const releasedIds = new Set(history.filter((event) =>
    event.type === 'spend.reservation-released' && event.reservationId
  ).map((event) => event.reservationId));
  const pending = history.filter((event) =>
    event.type === 'spend.reserved' && sameSpendKey(event, details) &&
    Date.parse(event.at) <= now && Number(event.expiresAt) > now &&
    event.reservationId && !committed.has(event.reservationId) &&
    !claimedIds.has(event.reservationId) && !releasedIds.has(event.reservationId)
  );
  const claimedSpend = claimed.reduce((sum, event) => sum + parseDecimal18(String(event.amount)), 0n);
  return pending.reduce((sum, event) => sum + parseDecimal18(String(event.amount)), used + claimedSpend);
}

function findReservation(history, event, now) {
  const committed = new Set(history.filter((entry) =>
    SPEND_EVENT_TYPES.has(entry.type) && entry.reservationId
  ).map((entry) => entry.reservationId));
  const released = new Set(history.filter((entry) =>
    entry.type === 'spend.reservation-released' && entry.reservationId
  ).map((entry) => entry.reservationId));
  const amount = parseDecimal18(String(event.amount));
  return history.find((entry) =>
    entry.type === 'spend.reserved' && entry.reservationId &&
    Number(entry.expiresAt) > now && !committed.has(entry.reservationId) &&
    !released.has(entry.reservationId) && sameSpendKey(entry, event) &&
    parseDecimal18(String(entry.amount)) === amount &&
    (!event.to || normalizeRecipient(event.network, entry.to) === normalizeRecipient(event.network, event.to))
  );
}

function recordAudit(event) {
  if (!SPEND_EVENT_TYPES.has(event?.type)) {
    const safe = makeAuditRecord(event);
    appendAuditUnlocked(safe);
    return safe;
  }
  return withPolicyLock(() => {
    const history = readAuditLog();
    const reservation = findReservation(history, event, Date.now());
    const safe = makeAuditRecord({
      ...event,
      ...(event.reservationId || !reservation ? {} : { reservationId: reservation.reservationId })
    });
    appendAuditUnlocked(safe);
    return safe;
  });
}

function claimSpendReservationForBroadcast(reservationId, details = {}) {
  if (!reservationId) return { active: false, reason: 'no-daily-limit-reservation' };
  return withPolicyLock(() => {
    const now = Date.now();
    const history = readAuditLog();
    const committed = history.some((event) =>
      SPEND_EVENT_TYPES.has(event.type) && event.reservationId === reservationId && event.status !== 'failed'
    );
    if (committed) throw new Error('Wallet policy blocked this transaction: daily spend reservation was already consumed');
    const claimed = history.some((event) =>
      event.type === 'spend.broadcast-claimed' && event.reservationId === reservationId
    );
    if (claimed) throw new Error('Wallet policy blocked this transaction: daily spend reservation is already claimed by another broadcast attempt');
    const reservation = history.find((event) =>
      event.type === 'spend.reserved' && event.reservationId === reservationId
    );
    if (!reservation) throw new Error('Wallet policy blocked this transaction: daily spend reservation is missing; restart the transfer');
    if (Number(reservation.expiresAt) <= now) {
      throw new Error('Wallet policy blocked this transaction: daily spend reservation expired; restart the transfer to recheck the daily limit');
    }
    if (details.walletName && reservation.walletName !== details.walletName) throw new Error('Wallet policy reservation wallet mismatch');
    if (details.network && reservation.network !== details.network) throw new Error('Wallet policy reservation network mismatch');
    if (details.asset && reservation.asset !== details.asset) throw new Error('Wallet policy reservation asset mismatch');
    if (details.amount !== undefined && parseDecimal18(String(reservation.amount)) !== parseDecimal18(String(details.amount))) {
      throw new Error('Wallet policy reservation amount mismatch');
    }
    if (details.to && normalizeRecipient(details.network, reservation.to) !== normalizeRecipient(details.network, details.to)) {
      throw new Error('Wallet policy reservation recipient mismatch');
    }
    if (history.some((event) => event.type === 'spend.reservation-released' && event.reservationId === reservationId)) {
      throw new Error('Wallet policy blocked this transaction: daily spend reservation was released');
    }
    appendAuditUnlocked(makeAuditRecord({
      type: 'spend.broadcast-claimed',
      walletName: reservation.walletName,
      network: reservation.network,
      asset: reservation.asset,
      amount: reservation.amount,
      to: reservation.to,
      reservationId,
      expiresAt: reservation.expiresAt,
      status: 'claimed'
    }));
    return { claimed: true, expiresAt: Number(reservation.expiresAt) };
  });
}

function releaseSpendReservation(reservationId, details = {}) {
  if (!reservationId) return { released: false, reason: 'no-daily-limit-reservation' };
  return withPolicyLock(() => {
    const history = readAuditLog();
    const reservation = history.find((event) => event.type === 'spend.reserved' && event.reservationId === reservationId);
    if (!reservation) return { released: false, reason: 'reservation-not-found' };
    if (details.walletName && reservation.walletName !== details.walletName) throw new Error('Wallet policy reservation wallet mismatch');
    if (details.network && reservation.network !== details.network) throw new Error('Wallet policy reservation network mismatch');
    if (details.asset && reservation.asset !== details.asset) throw new Error('Wallet policy reservation asset mismatch');
    if (details.amount !== undefined && parseDecimal18(String(reservation.amount)) !== parseDecimal18(String(details.amount))) {
      throw new Error('Wallet policy reservation amount mismatch');
    }
    if (details.to && normalizeRecipient(details.network, reservation.to) !== normalizeRecipient(details.network, details.to)) {
      throw new Error('Wallet policy reservation recipient mismatch');
    }
    if (history.some((event) => event.type === 'spend.broadcast-claimed' && event.reservationId === reservationId) ||
        history.some((event) => SPEND_EVENT_TYPES.has(event.type) && event.reservationId === reservationId && event.status !== 'failed')) {
      throw new Error('Wallet policy cannot release a reservation after broadcast was claimed');
    }
    if (history.some((event) => event.type === 'spend.reservation-released' && event.reservationId === reservationId)) {
      return { released: false, reason: 'already-released' };
    }
    appendAuditUnlocked(makeAuditRecord({
      type: 'spend.reservation-released',
      walletName: reservation.walletName, network: reservation.network,
      asset: reservation.asset, amount: reservation.amount, to: reservation.to,
      reservationId, status: 'released'
    }));
    return { released: true };
  });
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ':' + stableStringify(value[key])
  ).join(',') + '}';
}

function getPolicyHash(policy = readPolicy()) {
  if (!policy) return null;
  return crypto.createHash('sha256').update(stableStringify(policy), 'utf8').digest('hex');
}

function revalidateTransferPolicy({ reservationId, details, policyHash }) {
  return withPolicyLock(() => {
    const policy = readPolicy();
    if (!policy) throw new Error('Cloud transaction blocked: wallet policy is missing');
    if (typeof policyHash !== 'string' || getPolicyHash(policy) !== policyHash) {
      throw new Error('Cloud transaction blocked: wallet policy changed after approval');
    }
    const config = selectPolicy(policy, details.walletName, details.network) || {};
    if (details.skipRecipientWhitelist !== true) enforceRecipientPolicy(config, details);
    const amount = parseDecimal18(String(details.amount));
    const maxMap = config.maxPerTransaction || {};
    const dailyMap = config.dailySpendLimits || {};
    if (maxMap[details.asset] === undefined) {
      throw new Error('Cloud transaction blocked: maxPerTransaction must be configured for ' + details.asset);
    }
    if (amount > parseDecimal18(String(maxMap[details.asset]))) {
      throw new Error('Cloud transaction blocked: maxPerTransaction policy failed');
    }
    if (dailyMap[details.asset] === undefined) {
      throw new Error('Cloud transaction blocked: dailySpendLimits must be configured for ' + details.asset);
    }
    if (!reservationId) {
      throw new Error('Cloud transaction blocked: daily spend reservation is missing');
    }
    const history = readAuditLog();
    const reservation = history.find((event) => event.type === 'spend.reserved' && event.reservationId === reservationId);
    const released = history.some((event) => event.type === 'spend.reservation-released' && event.reservationId === reservationId);
    const claimed = history.some((event) => event.type === 'spend.broadcast-claimed' && event.reservationId === reservationId);
    const committed = history.some((event) => SPEND_EVENT_TYPES.has(event.type) && event.reservationId === reservationId && event.status !== 'failed');
    if (!reservation || released || claimed || committed || Number(reservation.expiresAt) <= Date.now()) {
      throw new Error('Cloud transaction blocked: reservation is missing, expired, released, or already used');
    }
    if (!sameSpendKey(reservation, details) ||
        parseDecimal18(String(reservation.amount)) !== amount ||
        normalizeRecipient(details.network, reservation.to) !== normalizeRecipient(details.network, details.to)) {
      throw new Error('Cloud transaction blocked: reservation does not match the approved transaction');
    }
    return true;
  });
}

function reserveDailySpend(details, amount, limit) {
  return withPolicyLock(() => {
    const now = Date.now();
    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    const history = readAuditLog();
    const used = sumDailySpend(history, details, start.getTime(), now);
    if (used + amount > limit) {
      appendAuditUnlocked(makeAuditRecord({
        type: 'policy.denied', walletName: details.walletName, network: details.network,
        asset: details.asset, amount: details.amount, to: details.to, status: 'blocked'
      }));
      throw new Error(`Wallet policy blocked this transfer: daily spend limit for ${details.asset} would be exceeded`);
    }
    const reservationId = crypto.randomUUID();
    appendAuditUnlocked(makeAuditRecord({
      type: 'spend.reserved', walletName: details.walletName, network: details.network,
      asset: details.asset, amount: details.amount, to: details.to,
      reservationId, expiresAt: now + RESERVATION_TTL_MS, status: 'pending'
    }));
    return reservationId;
  });
}

function readPolicy() {
  const filePath = getDataPath('AGENT_WALLET_POLICY', 'policy.json');
  let fd;
  try {
    const noFollow = process.platform === 'win32' ? 0 : (fs.constants.O_NOFOLLOW || 0);
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | noFollow);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Wallet policy must be a regular file, not a symlink');
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) throw new Error('Wallet policy permissions must be owner-only (0600)');
    const policy = JSON.parse(fs.readFileSync(fd, 'utf8'));
    if (!policy || typeof policy !== 'object' || Array.isArray(policy) || (policy.version !== undefined && policy.version !== 1)) throw new Error('Unsupported wallet policy format');
    return policy;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) {}
    }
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
  if (chain === 'solana' || chain.startsWith('solana-')) return value;
  if (chain === 'bitcoin' || chain.startsWith('bitcoin-')) {
    // Bech32/Bech32m SegWit addresses are case-insensitive (but must not mix case);
    // legacy Base58Check addresses remain case-sensitive.
    if (/^(bc1|tb1|bcrt1)/i.test(value)) return value.toLowerCase();
    return value;
  }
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

async function assertTransferAllowed(details, options = {}) {
  const policy = readPolicy();
  if (!policy) {
    if (options.requirePolicy === true) throw new Error('Cloud transaction blocked: wallet policy is missing');
    return { enforced: false };
  }
  const policyHash = getPolicyHash(policy);
  const config = selectPolicy(policy, details.walletName, details.network) || {};
  if (details.skipRecipientWhitelist !== true) enforceRecipientPolicy(config, details);
  const amount = parseDecimal18(String(details.amount));
  const maxMap = config.maxPerTransaction || {};
  const dailyMap = config.dailySpendLimits || {};
  if (options.requirePolicy === true && maxMap[details.asset] === undefined) {
    throw new Error('Cloud transaction blocked: maxPerTransaction must be configured for ' + details.asset);
  }
  if (options.requirePolicy === true && dailyMap[details.asset] === undefined) {
    throw new Error('Cloud transaction blocked: dailySpendLimits must be configured for ' + details.asset);
  }
  if (maxMap[details.asset] !== undefined && amount > parseDecimal18(String(maxMap[details.asset]))) {
    recordAudit({ type: 'policy.denied', walletName: details.walletName, network: details.network, asset: details.asset, amount: details.amount, to: details.to, status: 'blocked' });
    throw new Error(`Wallet policy blocked this transfer: exceeds maxPerTransaction for ${details.asset}`);
  }
  if (dailyMap[details.asset] !== undefined) {
    const reservationId = reserveDailySpend(
      details, amount, parseDecimal18(String(dailyMap[details.asset]))
    );
    return { enforced: true, policyHash, reservationId, reservationExpiresInMs: RESERVATION_TTL_MS };
  }
  return { enforced: true, policyHash };
}

module.exports = {
  assertTransferAllowed, assertRecipientAllowed, recordAudit, readAuditLog, readPolicy,
  writePolicy, getPolicyHash, revalidateTransferPolicy, releaseSpendReservation,
  parseDecimal18, normalizeRecipient, reserveDailySpend, sumDailySpend,
  claimSpendReservationForBroadcast, RESERVATION_TTL_MS
};
