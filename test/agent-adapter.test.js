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
});
