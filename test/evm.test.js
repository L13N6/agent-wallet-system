'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getNetworkConfig, NETWORKS } = require('../evm');

test('EVM registry contains the original networks plus Ethereum Sepolia, Robinhood and Ink mainnets/testnets', () => {
  assert.equal(getNetworkConfig('ethereum').chainId, 1n);
  assert.equal(getNetworkConfig('ethereum-sepolia').chainId, 11155111n);
  assert.equal(getNetworkConfig('avalanche').chainId, 43114n);
  assert.equal(getNetworkConfig('avalanche-fuji').chainId, 43113n);
  assert.equal(getNetworkConfig('xlayer').chainId, 196n);
  assert.equal(getNetworkConfig('xlayer-testnet').chainId, 1952n);
  assert.equal(getNetworkConfig('ethereum-sepolia').symbol, 'ETH');
  assert.equal(getNetworkConfig('ethereum-sepolia').rpcEnv, 'ETHEREUM_SEPOLIA_RPC_URL');
  assert.equal(getNetworkConfig('base').chainId, 8453n);
  assert.equal(getNetworkConfig('arbitrum').chainId, 42161n);
  assert.equal(getNetworkConfig('robinhood').chainId, 4663n);
  assert.equal(getNetworkConfig('robinhood-testnet').chainId, 46630n);
  assert.equal(getNetworkConfig('ink').chainId, 57073n);
  assert.equal(getNetworkConfig('ink-sepolia').chainId, 763373n);
  assert.equal(getNetworkConfig('robinhood').symbol, 'ETH');
  assert.equal(getNetworkConfig('ink').symbol, 'ETH');
});

test('each network has a default RPC, environment override and explorer', () => {
  for (const [name, config] of Object.entries(NETWORKS)) {
    assert.match(config.rpc, /^https:\/\//, name + ' RPC');
    assert.ok(config.rpcEnv, name + ' environment override');
    assert.match(config.explorer, /^https:\/\//, name + ' explorer');
  }
});

test('unsupported EVM network is rejected before use', () => {
  assert.throws(() => getNetworkConfig('unknown'));
});
