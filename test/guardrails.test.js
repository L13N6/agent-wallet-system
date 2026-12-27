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

test('policy supports max-per-transaction and daily spend limits', async () => {
  guard.writePolicy({ version: 1, default: { maxPerTransaction: { ETH: '1' }, dailySpendLimits: { ETH: '2' } } });
  await guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.5', to: '0x0000000000000000000000000000000000000001' });
  await assert.rejects(() => guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '1.1', to: '0x0000000000000000000000000000000000000001' }), /maxPerTransaction/);
  guard.recordAudit({ type: 'transfer.broadcast', walletName: 'w1', network: 'base', asset: 'ETH', amount: '1.5', status: 'success' });
  await assert.rejects(() => guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.6', to: '0x0000000000000000000000000000000000000001' }), /daily spend limit/);
});

test('policy supports recipient allowlists', async () => {
  guard.writePolicy({ version: 1, default: { requireRecipientWhitelist: true, allowedRecipients: ['0x0000000000000000000000000000000000000002'] } });
  await assert.rejects(() => guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.1', to: '0x0000000000000000000000000000000000000001' }), /allowlist/);
  await guard.assertTransferAllowed({ walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.1', to: '0x0000000000000000000000000000000000000002' });
});

test('audit log records transaction metadata without secret fields', () => {
  try { fs.unlinkSync(process.env.AGENT_WALLET_AUDIT_LOG); } catch {}
  const event = guard.recordAudit({ type: 'transfer.broadcast', walletName: 'w1', network: 'base', asset: 'ETH', amount: '0.1', to: '0x1', txHash: '0xabc', privateKey: 'must-not-persist' });
  assert.equal(event.walletName, 'w1');
  assert.equal(event.privateKey, undefined);
  assert.equal(guard.readAuditLog().length, 1);
});

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
