'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../index');
const { NETWORKS } = require('../evm');

test('new registries include Sui, Bitcoin, Avalanche and X Layer', () => {
  assert.ok(api.sui.NETWORKS.mainnet);
  assert.ok(api.sui.NETWORKS.testnet);
  assert.ok(api.bitcoin.NETWORKS.mainnet);
  assert.ok(api.bitcoin.NETWORKS.testnet);
  assert.equal(NETWORKS.avalanche.chainId, 43114n);
  assert.equal(NETWORKS['avalanche-fuji'].chainId, 43113n);
  assert.equal(NETWORKS.xlayer.chainId, 196n);
  assert.equal(NETWORKS['xlayer-testnet'].chainId, 1952n);
});

test('new modules expose executable APIs', () => {
  assert.equal(typeof api.sui.createWallet, 'function');
  assert.equal(typeof api.bitcoin.transfer, 'function');
  assert.equal(typeof api.lifi.getQuote, 'function');
  assert.equal(typeof api.lifi.executeQuote, 'function');
  assert.equal(typeof api.lifi.getStatus, 'function');
  assert.equal(typeof api.portfolio.getWalletPortfolio, 'function');
  assert.equal(typeof api.security.scanToken, 'function');
  assert.equal(typeof api.walletManager.importEvmPrivateKey, 'function');
  assert.equal(typeof api.walletManager.importBitcoinMnemonic, 'function');
  assert.equal(typeof api.auditLog.list, 'function');
});
