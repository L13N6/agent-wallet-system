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


test('remote EVM signer requires an explicit wallet allowlist and rejects other wallets before reading secrets', async () => {
  const { createEvmIntentCallbacks } = require('../agent-adapter');
  const calls = [];
  const fakeEvm = {
    async prepareTransferIntent(request, password) {
      calls.push(['prepare', request.walletName, password]);
      return { prepared: true };
    },
    async executePreparedTransfer(payload, password, hash) {
      calls.push(['execute', payload.walletName, password, hash]);
      return { status: 'submitted' };
    },
    revalidatePreparedTransfer(payload, hash) {
      calls.push(['revalidate', payload.walletName, hash]);
      return true;
    },
    releasePreparedTransfer(payload) {
      calls.push(['release', payload.walletName]);
      return { released: true };
    }
  };
  assert.throws(() => createEvmIntentCallbacks({
    getPassword: async () => 'backend-secret', evmModule: fakeEvm
  }), /allowedWallets/);

  let secretReads = 0;
  const signer = createEvmIntentCallbacks({
    allowedWallets: ['muse-sepolia'],
    getPassword: async () => { secretReads += 1; return 'backend-secret'; },
    evmModule: fakeEvm
  });
  await assert.rejects(() => signer.prepare({
    request: { walletName: 'other-wallet', network: 'ethereum-sepolia' }
  }), /not authorized/);
  await assert.rejects(() => signer.execute({
    executionPayload: { walletName: 'other-wallet', network: 'ethereum-sepolia' },
    payloadHash: 'a'.repeat(64)
  }), /not authorized/);
  assert.equal(secretReads, 0);

  await signer.prepare({ request: { walletName: 'muse-sepolia', network: 'ethereum-sepolia' } });
  await signer.execute({
    executionPayload: { walletName: 'muse-sepolia', network: 'ethereum-sepolia' },
    payloadHash: 'b'.repeat(64)
  });
  assert.equal(secretReads, 2);
  assert.equal(calls.length, 2);
});
