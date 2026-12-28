'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const skillRoot = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(skillRoot, 'test-audit-data-'));
process.env.AGENT_WALLET_AUDIT_LOG = path.join(temp, 'audit.log');
const guard = require('../guardrails');

test('audit records use the configured project workspace path and omit unlisted fields', () => {
  const event = guard.recordAudit({
    type: 'transfer.broadcast', walletName: 'wallet-a', network: 'base',
    asset: 'ETH', amount: '25', to: '0x0000000000000000000000000000000000000001',
    txHash: '0x1234', privateKey: 'not-an-audit-field'
  });
  assert.equal(event.walletName, 'wallet-a');
  assert.equal(event.privateKey, undefined);
  assert.equal(guard.readAuditLog().length, 1);
});

test('decimal amounts retain exact integer parsing', () => {
  assert.equal(guard.parseDecimal18('1.25'), 1250000000000000000n);
  assert.throws(() => guard.parseDecimal18('1.1234567890123456789'));
});

test('authorization metadata has only approve-decline mode', () => {
  assert.deepEqual(guard.readAuthorizationMode(), { version: 1, approvalMode: 'approve-decline' });
});

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
