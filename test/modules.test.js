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


test('external EVM wallet transaction builder returns unsigned data without any private-key field', () => {
  const { toOwnerWalletTransaction } = require('../evm');
  const native = toOwnerWalletTransaction({
    version: 1,
    family: 'evm',
    from: '0x0000000000000000000000000000000000000001',
    gasLimit: '21000',
    feeType: 'eip1559',
    maxFeePerGas: '3000000000',
    maxPriorityFeePerGas: '1000000000',
    ownerTransaction: {
      to: '0x0000000000000000000000000000000000000002',
      data: '0x',
      value: '1000000000000000'
    }
  });
  assert.equal(native.from, '0x0000000000000000000000000000000000000001');
  assert.equal(native.to, '0x0000000000000000000000000000000000000002');
  assert.equal(native.value, '0x38d7ea4c68000');
  assert.equal(native.gas, '0x5208');
  assert.equal(native.maxFeePerGas, '0xb2d05e00');
  assert.equal(native.maxPriorityFeePerGas, '0x3b9aca00');
  assert.equal(Object.keys(native).some((key) => /private|secret|mnemonic|signed/i.test(key)), false);
});

test('external EVM transaction builder rejects malformed and signed transaction payloads', () => {
  const { toOwnerWalletTransaction } = require('../evm');
  assert.throws(() => toOwnerWalletTransaction({ family: 'evm' }), /Invalid unsigned external-wallet transaction/);
});
