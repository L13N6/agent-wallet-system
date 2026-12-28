'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallet-approval-'));
process.env.AGENT_WALLET_AUDIT_LOG = path.join(temp, 'audit.log');
process.env.AGENT_WALLET_POLICY = path.join(temp, 'policy.json');
const guard = require('../guardrails');

test('wallet writes do not require spending caps or daily limits', async () => {
  const details = { walletName: 'wallet-a', network: 'base', asset: 'ETH', amount: '25', to: '0x0000000000000000000000000000000000000001' };
  assert.equal((await guard.assertTransferAllowed(details)).approvalRequired, true);
  assert.equal(guard.revalidateTransferPolicy({ details }), true);
});

test('recipient allowlists are not authorization gates', async () => {
  assert.equal((await guard.assertRecipientAllowed({
    walletName: 'wallet-a', network: 'base', to: '0x0000000000000000000000000000000000000009'
  })).enforced, true);
  assert.equal(guard.enforceRecipientPolicy({ requireRecipientWhitelist: true, allowedRecipients: [] }, {
    network: 'base', to: '0x0000000000000000000000000000000000000009'
  }), true);
});

test('approval-only mode does not reserve or block spending', async () => {
  assert.equal(guard.reserveDailySpend({}, 100n, 1n), null);
  assert.equal(guard.claimSpendReservationForBroadcast(null).claimed, true);
  assert.equal(guard.releaseSpendReservation(null).released, true);
  assert.equal(guard.sumDailySpend([], {}, 0, Date.now()), 0n);
});

test('audit records are written inside the configured project workspace path', () => {
  const event = guard.recordAudit({
    type: 'transfer.broadcast', walletName: 'wallet-a', network: 'base',
    asset: 'ETH', amount: '25', to: '0x0000000000000000000000000000000000000001',
    txHash: '0x1234', privateKey: 'not-persisted'
  });
  assert.equal(event.walletName, 'wallet-a');
  assert.equal(event.privateKey, undefined);
  assert.equal(guard.readAuditLog().length, 1);
});

test('decimal amounts retain exact integer parsing', () => {
  assert.equal(guard.parseDecimal18('1.25'), 1250000000000000000n);
  assert.throws(() => guard.parseDecimal18('1.1234567890123456789'));
});

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
