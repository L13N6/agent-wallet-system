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
  assert.equal(typeof api.sui.createWallet, 'function');
  assert.equal(typeof api.bitcoin.transfer, 'function');
  assert.equal(typeof api.lifi.getQuote, 'function');
  assert.equal(typeof api.portfolio.getWalletPortfolio, 'function');
  assert.equal(typeof api.security.scanToken, 'function');
  assert.equal(typeof api.auditLog.list, 'function');
  assert.equal(typeof api.walletManager.list, 'function');
  assert.equal(typeof api.walletPolicy.get, 'function');
});


test('EVM portfolio honours a single explicit network and preserves explicit multi-network selection', () => {
  const { selectEvmPortfolioNetworks } = require('../portfolio');
  assert.deepEqual(selectEvmPortfolioNetworks({ network: 'ethereum-sepolia' }), ['ethereum-sepolia']);
  assert.deepEqual(selectEvmPortfolioNetworks({ networks: ['base', 'ethereum-sepolia'] }), ['base', 'ethereum-sepolia']);
  assert.deepEqual(selectEvmPortfolioNetworks({}), ['ethereum', 'base', 'arbitrum', 'optimism', 'bsc', 'polygon', 'avalanche', 'xlayer']);
});
