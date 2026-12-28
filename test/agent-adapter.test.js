'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentAdapter, createEvmIntentCallbacks } = require('../agent-adapter');

test('agent adapter requires credential and approval callbacks', () => {
  assert.throws(() => createAgentAdapter({ confirm: async () => true }), /getPassword/);
  assert.throws(() => createAgentAdapter({ getPassword: async () => 'secret' }), /confirm/);
});

test('agent adapter exposes framework-neutral wallet operations', () => {
  const adapter = createAgentAdapter({
    getPassword: async () => 'test-secret',
    confirm: async () => true
  });
  for (const [namespace, methods] of Object.entries({
    evm: ['getBalance', 'transferNative', 'transferToken', 'swap'],
    solana: ['getBalance', 'transfer', 'transferToken'],
    sui: ['createWallet', 'getObjects', 'transfer'],
    bitcoin: ['getUtxos', 'transfer'],
    lifi: ['getQuote', 'executeQuote'],
    security: ['scanToken', 'revokeApproval'],
    wallets: ['create', 'import', 'list', 'exportRecovery'],
    policy: ['get'],
    audit: ['list']
  })) {
    for (const method of methods) assert.equal(typeof adapter[namespace][method], 'function');
  }
});

test('remote EVM signer uses all configured wallets when no optional wallet selection is supplied', async () => {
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
  const signer = createEvmIntentCallbacks({
    getPassword: async ({ walletName }) => 'secret-' + walletName,
    evmModule: fakeEvm
  });
  await signer.prepare({ request: { walletName: 'wallet-a', network: 'base' } });
  await signer.execute({ executionPayload: { walletName: 'wallet-b', network: 'base' }, payloadHash: 'a'.repeat(64) });
  assert.deepEqual(calls.map((x) => x[0]), ['prepare', 'execute']);
});
