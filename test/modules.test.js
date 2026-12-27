'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('public entry point loads all supported modules', () => {
  const api = require('../index');
  assert.ok(api.walletStore);
  assert.equal(typeof api.evm.getBalance, 'function');
  assert.equal(typeof api.evm.transferNative, 'function');
  assert.equal(typeof api.evm.transferToken, 'function');
  assert.equal(typeof api.solana.getBalance, 'function');
  assert.equal(typeof api.solana.transfer, 'function');
  assert.equal(typeof api.solana.transferToken, 'function');
  assert.equal(typeof api.swap.swap, 'function');
});
