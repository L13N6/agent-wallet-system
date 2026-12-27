'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getNetworkConfig } = require('../evm');

test('EVM network registry exposes supported canonical chain IDs', () => {
  assert.equal(getNetworkConfig('ethereum').chainId, 1n);
  assert.equal(getNetworkConfig('base').chainId, 8453n);
  assert.equal(getNetworkConfig('arbitrum').chainId, 42161n);
});

test('unsupported EVM network is rejected before use', () => {
  assert.throws(() => getNetworkConfig('unknown'));
});
