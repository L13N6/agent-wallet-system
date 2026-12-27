'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentAdapter } = require('../agent-adapter');

test('agent adapter requires secure credential and approval providers', () => {
  assert.throws(() => createAgentAdapter({ confirm: async () => true }), /getPassword/);
  assert.throws(() => createAgentAdapter({ getPassword: async () => 'secret' }), /confirm/);
});

test('agent adapter exposes framework-neutral EVM and Solana operations', () => {
  const adapter = createAgentAdapter({
    getPassword: async () => 'unused-test-secret',
    confirm: async () => true
  });
  assert.equal(typeof adapter.evm.getBalance, 'function');
  assert.equal(typeof adapter.evm.transferNative, 'function');
  assert.equal(typeof adapter.evm.transferToken, 'function');
  assert.equal(typeof adapter.evm.swap, 'function');
  assert.equal(typeof adapter.solana.getBalance, 'function');
  assert.equal(typeof adapter.solana.transfer, 'function');
  assert.equal(typeof adapter.solana.transferToken, 'function');
  assert.equal(typeof adapter.sui.createWallet, 'function');
  assert.equal(typeof adapter.sui.getObjects, 'function');
  assert.equal(typeof adapter.bitcoin.getUtxos, 'function');
  assert.equal(typeof adapter.lifi.getQuote, 'function');
  assert.equal(typeof adapter.portfolio.getPublic, 'function');
  assert.equal(typeof adapter.security.scanToken, 'function');
  assert.equal(typeof adapter.wallets.create, 'function');
  assert.equal(typeof adapter.wallets.import, 'function');
  assert.equal(typeof adapter.wallets.list, 'function');
  assert.equal(typeof adapter.policy.set, 'function');
  assert.equal(typeof adapter.audit.list, 'function');
});
