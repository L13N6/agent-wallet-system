'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallet-policy-'));
process.env.AGENT_WALLET_POLICY = path.join(temp, 'policy.json');
process.env.AGENT_WALLET_AUDIT_LOG = path.join(temp, 'audit.log');
const guard = require('../guardrails');

test('cloud policy fails closed when no policy file exists', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_POLICY); } catch {}
  await assert.rejects(() => guard.assertTransferAllowed({
    walletName: 'cloud-wallet', network: 'ethereum-sepolia', asset: 'ETH',
    amount: '0.1', to: '0x0000000000000000000000000000000000000001'
  }, { requirePolicy: true }), /policy is missing/);
});

test('cloud policy requires per-transaction and daily caps for each asset', async () => {
  guard.writePolicy({ version: 1, default: { maxPerTransaction: { ETH: '1' } } });
  await assert.rejects(() => guard.assertTransferAllowed({
    walletName: 'cloud-wallet', network: 'ethereum-sepolia', asset: 'ETH',
    amount: '0.25', to: '0x0000000000000000000000000000000000000001'
  }, { requirePolicy: true }), /dailySpendLimits must be configured/);

  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '2' } } });
  await assert.rejects(() => guard.assertTransferAllowed({
    walletName: 'cloud-wallet', network: 'ethereum-sepolia', asset: 'ETH',
    amount: '0.25', to: '0x0000000000000000000000000000000000000001'
  }, { requirePolicy: true }), /maxPerTransaction must be configured/);
});

test('cloud policy returns a stable hash and revalidates before execution', async () => {
  guard.writePolicy({ version: 1, default: { maxPerTransaction: { ETH: '1' }, dailySpendLimits: { ETH: '2' } } });
  const details = { walletName: 'cloud-wallet', network: 'ethereum-sepolia', asset: 'ETH', amount: '0.25', to: '0x0000000000000000000000000000000000000001' };
  const result = await guard.assertTransferAllowed(details, { requirePolicy: true });
  assert.equal(result.enforced, true);
  assert.match(result.policyHash, /^[a-f0-9]{64}$/);
  assert.equal(guard.revalidateTransferPolicy({ reservationId: result.reservationId, details, policyHash: result.policyHash }), true);
  guard.writePolicy({ version: 1, default: { maxPerTransaction: { ETH: '0.2' }, dailySpendLimits: { ETH: '2' } } });
  assert.throws(() => guard.revalidateTransferPolicy({ reservationId: result.reservationId, details, policyHash: result.policyHash }), /policy changed/);
  guard.releaseSpendReservation(result.reservationId, details);
});

test('released reservations no longer count and cannot be claimed', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '1' } } });
  const details = { walletName: 'release-wallet', network: 'base', asset: 'ETH', amount: '0.75', to: '0x0000000000000000000000000000000000000010' };
  const first = await guard.assertTransferAllowed(details);
  assert.equal(guard.releaseSpendReservation(first.reservationId, details).released, true);
  assert.equal(guard.releaseSpendReservation(first.reservationId, details).reason, 'already-released');
  const second = await guard.assertTransferAllowed(details);
  assert.ok(second.reservationId);
  assert.throws(() => guard.claimSpendReservationForBroadcast(first.reservationId, details), /released/);
});

test('reservation claim binds amount and recipient exactly', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '1' } } });
  const details = { walletName: 'exact-wallet', network: 'base', asset: 'ETH', amount: '0.2', to: '0x0000000000000000000000000000000000000011' };
  const result = await guard.assertTransferAllowed(details);
  assert.throws(() => guard.claimSpendReservationForBroadcast(result.reservationId, { ...details, amount: '0.1' }), /amount mismatch/);
  assert.throws(() => guard.claimSpendReservationForBroadcast(result.reservationId, { ...details, to: '0x0000000000000000000000000000000000000012' }), /recipient mismatch/);
  assert.equal(guard.claimSpendReservationForBroadcast(result.reservationId, details).claimed, true);
});

test('policy enforces per-transaction and daily spend limits', async () => {
  guard.writePolicy({ version: 1, default: { maxPerTransaction: { ETH: '1' }, dailySpendLimits: { ETH: '2' } } });
  await guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.5', to: '0x0000000000000000000000000000000000000001' });
  await assert.rejects(() => guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '1.1', to: '0x0000000000000000000000000000000000000001' }), /maxPerTransaction/);
  guard.recordAudit({ type: 'transfer.broadcast', walletName: 'w1', network: 'base', asset: 'ETH', amount: '1.5', status: 'success' });
  await assert.rejects(() => guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.6', to: '0x0000000000000000000000000000000000000001' }), /daily spend limit/);
});

test('policy enforces recipient allowlists', async () => {
  guard.writePolicy({ version: 1, default: { requireRecipientWhitelist: true, allowedRecipients: ['0x0000000000000000000000000000000000000002'] } });
  await assert.rejects(() => guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.1', to: '0x0000000000000000000000000000000000000001' }), /allowlist/);
  await guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.1', to: '0x0000000000000000000000000000000000000002' });
});

test('recipient allowlists preserve case for Solana and Bitcoin base58 addresses', async () => {
  const allowed = 'AbCdEfGhijkLMNop';
  const caseVariant = 'aBcDeFgHiJKlMNoP';
  guard.writePolicy({ version: 1, default: { requireRecipientWhitelist: true, allowedRecipients: [allowed] } });
  await guard.assertTransferAllowed({ walletName: 'w1', network: 'solana-mainnet', asset: 'SOL', amount: '0.1', to: allowed });
  await assert.rejects(
    () => guard.assertTransferAllowed({ walletName: 'w1', network: 'solana-mainnet', asset: 'SOL', amount: '0.1', to: caseVariant }),
    /allowlist/
  );
});

test('Bitcoin allowlists normalize Bech32 but preserve Base58 case', async () => {
  guard.writePolicy({
    version: 1,
    default: {
      requireRecipientWhitelist: true,
      allowedRecipients: [
        'bc1qexampleaddress',
        '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
      ]
    }
  });
  assert.equal(guard.normalizeRecipient('bitcoin-mainnet', 'BC1QEXAMPLEADDRESS'), 'bc1qexampleaddress');
  assert.equal(
    guard.normalizeRecipient('bitcoin-mainnet', '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'),
    '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
  );
  assert.notEqual(
    guard.normalizeRecipient('bitcoin-mainnet', '1boatslrhtknngkdxeeobr76b53lettpyt'),
    '1BoatSLRHtKNngkdXEeobR76b53LETtpyT'
  );
});

test('LI.FI recipient allowlist is evaluated against the destination network policy', async () => {
  const recipient = '0x0000000000000000000000000000000000000003';
  guard.writePolicy({
    version: 1,
    default: { requireRecipientWhitelist: false },
    wallets: {
      w1: {
        networks: {
          ethereum: { requireRecipientWhitelist: true, allowedRecipients: [recipient] }
        }
      }
    }
  });
  await guard.assertTransferAllowed({
    walletName: 'w1', network: 'base', asset: 'USDC', amount: '1', to: recipient,
    skipRecipientWhitelist: true
  });
  await guard.assertRecipientAllowed({ walletName: 'w1', network: 'ethereum', to: recipient });
  await assert.rejects(
    () => guard.assertRecipientAllowed({
      walletName: 'w1', network: 'ethereum', to: '0x0000000000000000000000000000000000000004'
    }),
    /allowlist/
  );
});

test('daily spending reservations are atomic under parallel requests', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({
    version: 1,
    default: { dailySpendLimits: { ETH: '1' } }
  });
  const { execFile } = require('node:child_process');
  const { promisify } = require('node:util');
  const execFileAsync = promisify(execFile);
  const guardPath = path.join(__dirname, '..', 'guardrails.js');
  const childScript = `
    const guard = require(${JSON.stringify(guardPath)});
    guard.assertTransferAllowed({
      walletName: 'parallel-wallet', network: 'base', asset: 'ETH', amount: '0.2',
      to: '0x0000000000000000000000000000000000000005'
    }).then(() => process.stdout.write('allowed')).catch((error) => {
      if (error.message.includes('daily spend limit')) process.stdout.write('denied');
      else { console.error(error); process.exitCode = 1; }
    });
  `;
  const children = await Promise.all(Array.from({ length: 10 }, () =>
    execFileAsync(process.execPath, ['-e', childScript], { env: { ...process.env } })
  ));
  assert.equal(children.filter((result) => result.stdout === 'allowed').length, 5);
  assert.equal(children.filter((result) => result.stdout === 'denied').length, 5);

  const broadcast = guard.recordAudit({
    type: 'transfer.broadcast', walletName: 'parallel-wallet', network: 'base',
    asset: 'ETH', amount: '0.2', status: 'success', txHash: '0xparallel'
  });
  assert.ok(broadcast.reservationId, 'broadcast should consume one matching reservation');
  await assert.rejects(() => guard.assertTransferAllowed({
    walletName: 'parallel-wallet', network: 'base', asset: 'ETH', amount: '0.01',
    to: '0x0000000000000000000000000000000000000005'
  }), /daily spend limit/);
});

test('broadcast claim requires a live daily-spend reservation and is one-shot', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '1' } } });
  const policy = await guard.assertTransferAllowed({
    walletName: 'reservation-wallet',
    network: 'base',
    asset: 'ETH',
    amount: '0.25',
    to: '0x0000000000000000000000000000000000000006'
  });
  assert.ok(policy.reservationId);
  assert.deepEqual(
    guard.claimSpendReservationForBroadcast(policy.reservationId, {
      walletName: 'reservation-wallet', network: 'base', asset: 'ETH'
    }),
    { claimed: true, expiresAt: Number(guard.readAuditLog().find((event) => event.reservationId === policy.reservationId).expiresAt) }
  );
  assert.throws(
    () => guard.claimSpendReservationForBroadcast(policy.reservationId, {
      walletName: 'reservation-wallet', network: 'base', asset: 'ETH'
    }),
    /already claimed/
  );
});

test('expired spend reservations cannot be claimed', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '1' } } });
  const policy = await guard.assertTransferAllowed({
    walletName: 'expired-wallet',
    network: 'base',
    asset: 'ETH',
    amount: '0.25',
    to: '0x0000000000000000000000000000000000000008'
  });
  const history = guard.readAuditLog();
  const reservation = history.find((event) => event.reservationId === policy.reservationId);
  reservation.expiresAt = Date.now() - 1;
  fs.writeFileSync(process.env.AGENT_WALLET_AUDIT_LOG, history.map((event) => JSON.stringify(event)).join('\n') + '\n', { mode: 0o600 });
  assert.throws(
    () => guard.claimSpendReservationForBroadcast(policy.reservationId, {
      walletName: 'expired-wallet', network: 'base', asset: 'ETH'
    }),
    /reservation expired/
  );
});

test('spend reservation cannot be claimed by another wallet or reused after broadcast', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '1' } } });
  const policy = await guard.assertTransferAllowed({
    walletName: 'reservation-owner',
    network: 'base',
    asset: 'ETH',
    amount: '0.1',
    to: '0x0000000000000000000000000000000000000007'
  });
  assert.throws(
    () => guard.claimSpendReservationForBroadcast(policy.reservationId, {
      walletName: 'someone-else', network: 'base', asset: 'ETH'
    }),
    /wallet mismatch/
  );
  guard.claimSpendReservationForBroadcast(policy.reservationId, {
    walletName: 'reservation-owner', network: 'base', asset: 'ETH'
  });
  guard.recordAudit({
    type: 'transfer.broadcast', walletName: 'reservation-owner', network: 'base',
    asset: 'ETH', amount: '0.1', reservationId: policy.reservationId, status: 'success'
  });
  assert.throws(() => guard.claimSpendReservationForBroadcast(policy.reservationId), /already consumed/);
  assert.deepEqual(guard.claimSpendReservationForBroadcast(null), {
    active: false, reason: 'no-daily-limit-reservation'
  });
});

test('a spend reservation can only be claimed by one concurrent process', async () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  guard.writePolicy({ version: 1, default: { dailySpendLimits: { ETH: '1' } } });
  const policy = await guard.assertTransferAllowed({
    walletName: 'claim-race-wallet',
    network: 'base',
    asset: 'ETH',
    amount: '0.2',
    to: '0x0000000000000000000000000000000000000009'
  });
  const { execFile } = require('node:child_process');
  const { promisify } = require('node:util');
  const execFileAsync = promisify(execFile);
  const guardPath = path.join(__dirname, '..', 'guardrails.js');
  const childScript = `
    const guard = require(${JSON.stringify(guardPath)});
    try {
      guard.claimSpendReservationForBroadcast(${JSON.stringify(policy.reservationId)}, {
        walletName: 'claim-race-wallet', network: 'base', asset: 'ETH'
      });
      process.stdout.write('claimed');
    } catch (error) {
      if (/already claimed/.test(error.message)) process.stdout.write('denied');
      else { console.error(error); process.exitCode = 1; }
    }
  `;
  const results = await Promise.all(Array.from({ length: 8 }, () =>
    execFileAsync(process.execPath, ['-e', childScript], { env: { ...process.env } })
  ));
  assert.equal(results.filter((result) => result.stdout === 'claimed').length, 1);
  assert.equal(results.filter((result) => result.stdout === 'denied').length, 7);
});

test('active spend reservations continue counting across UTC midnight', () => {
  const now = Date.parse('2026-12-28T00:05:00.000Z');
  const startOfDay = Date.parse('2026-12-28T00:00:00.000Z');
  const history = [{
    type: 'spend.reserved',
    walletName: 'midnight-wallet',
    network: 'base',
    asset: 'ETH',
    amount: '0.4',
    reservationId: 'reservation-before-midnight',
    expiresAt: now + 60_000,
    at: '2026-12-27T23:59:40.000Z'
  }];
  const used = guard.sumDailySpend(history, {
    walletName: 'midnight-wallet', network: 'base', asset: 'ETH'
  }, startOfDay, now);
  assert.equal(used, 400000000000000000n);
});

test('claimed broadcast reservations remain charged after their 30-minute lease expires', () => {
  const start = Date.parse('2026-12-27T00:00:00.000Z');
  const now = Date.parse('2026-12-27T12:00:00.000Z');
  const details = { walletName: 'claimed-wallet', network: 'base', asset: 'ETH' };
  const history = [{
    type: 'spend.reserved', ...details, amount: '0.3', reservationId: 'claimed-reservation',
    expiresAt: Date.parse('2026-12-27T00:31:00.000Z'), at: '2026-12-27T00:01:00.000Z'
  }, {
    type: 'spend.broadcast-claimed', ...details, amount: '0.3', reservationId: 'claimed-reservation',
    expiresAt: Date.parse('2026-12-27T00:31:00.000Z'), status: 'claimed', at: '2026-12-27T00:02:00.000Z'
  }];
  assert.equal(guard.sumDailySpend(history, details, start, now), 300000000000000000n);
});

test('committed reservations from before UTC midnight do not consume the next day limit', () => {
  const now = Date.parse('2026-12-28T00:05:00.000Z');
  const startOfDay = Date.parse('2026-12-28T00:00:00.000Z');
  const reservation = {
    type: 'spend.reserved',
    walletName: 'midnight-wallet',
    network: 'base',
    asset: 'ETH',
    amount: '0.4',
    reservationId: 'committed-before-midnight',
    expiresAt: now + 60_000,
    at: '2026-12-27T23:59:40.000Z'
  };
  const broadcast = {
    type: 'transfer.broadcast',
    walletName: 'midnight-wallet',
    network: 'base',
    asset: 'ETH',
    amount: '0.4',
    reservationId: 'committed-before-midnight',
    status: 'success',
    at: '2026-12-27T23:59:55.000Z'
  };
  const used = guard.sumDailySpend([reservation, broadcast], {
    walletName: 'midnight-wallet', network: 'base', asset: 'ETH'
  }, startOfDay, now);
  assert.equal(used, 0n);
});

test('malformed audit log entries fail closed instead of being ignored', () => {
  fs.writeFileSync(process.env.AGENT_WALLET_AUDIT_LOG, [
    JSON.stringify({ type: 'transfer.broadcast', walletName: 'w1', network: 'base', asset: 'ETH', amount: '1', status: 'success', at: new Date().toISOString() }),
    '{"type":"transfer.broadcast","amount":'
  ].join('\n') + '\n', { mode: 0o600 });
  assert.throws(() => guard.readAuditLog(), /malformed entry/);
});

test('custom audit path refuses shared parent directories without changing their mode', () => {
  if (process.platform === 'win32') return;
  const originalPath = process.env.AGENT_WALLET_AUDIT_LOG;
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallet-audit-shared-'));
  try {
    fs.chmodSync(shared, 0o755);
    process.env.AGENT_WALLET_AUDIT_LOG = path.join(shared, 'audit.log');
    assert.throws(
      () => guard.recordAudit({ type: 'test.event', walletName: 'w1', status: 'ok' }),
      /owner-only permissions/
    );
    assert.equal(fs.statSync(shared).mode & 0o777, 0o755);
  } finally {
    if (originalPath === undefined) delete process.env.AGENT_WALLET_AUDIT_LOG;
    else process.env.AGENT_WALLET_AUDIT_LOG = originalPath;
    fs.rmSync(shared, { recursive: true, force: true });
  }
});

test('audit log rejects group or world-readable permissions', () => {
  if (process.platform === 'win32') return;
  fs.writeFileSync(process.env.AGENT_WALLET_AUDIT_LOG, JSON.stringify({ at: new Date().toISOString() }) + '\n', { mode: 0o600 });
  fs.chmodSync(process.env.AGENT_WALLET_AUDIT_LOG, 0o644);
  assert.throws(() => guard.readAuditLog(), /owner-only/);
  fs.chmodSync(process.env.AGENT_WALLET_AUDIT_LOG, 0o600);
});

test('audit log reader does not silently truncate history at 5000 records', () => {
  const lines = Array.from({ length: 5005 }, (_, index) => JSON.stringify({ at: new Date().toISOString(), index }));
  fs.writeFileSync(process.env.AGENT_WALLET_AUDIT_LOG, lines.join('\n') + '\n', { mode: 0o600 });
  assert.equal(guard.readAuditLog().length, 5005);
});

test('audit log excludes secret fields', () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  const event = guard.recordAudit({ type: 'transfer.broadcast', walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.1', to: '0x1', txHash: '0xabc', privateKey: 'must-not-persist' });
  assert.equal(event.walletName, 'w1');
  assert.equal(event.privateKey, undefined);
  assert.equal(guard.readAuditLog().length, 1);
});

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
