'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMuseMcpServer, serializeResult, tools } = require('../muse-mcp-server');

function fixture() {
  const state = { wallets: [], policy: { version: 1, default: {}, wallets: {} }, calls: [] };
  const adapter = {
    wallets: {
      async list() { return structuredClone(state.wallets); },
      async create(name, chain, network) { state.calls.push(['create', name]); state.wallets.push({ name, chain, network }); return {}; },
      async getAddress(name) { return { walletName: name, chain: 'evm', address: '0x1111111111111111111111111111111111111111' }; }
    },
    portfolio: { async getWallet() { return { reports: [{ address: '0x1111111111111111111111111111111111111111', network: 'ethereum-sepolia', chainId: '11155111', assets: [{ type: 'native', symbol: 'ETH', balance: '0.5', decimals: 18 }] }] }; } },
    evm: {
      async getBalance() { return { balance: '1.0', symbol: 'ETH' }; },
      async transferNative(...args) { state.calls.push(['native', ...args]); return { hash: '0x' + 'a'.repeat(64), status: 1 }; },
      async transferToken(...args) { state.calls.push(['token', ...args]); return { hash: '0x' + 'b'.repeat(64), status: 1 }; }
    },
    policy: {
      async get() { return structuredClone(state.policy); },
      async set(value) { state.policy = structuredClone(value); state.calls.push(['policy']); return { status: 'saved' }; }
    },
    audit: { async list() { return []; } }
  };
  return { adapter, state };
}

test('MCP lists tools and marks side-effecting operations as writes', async () => {
  const server = createMuseMcpServer(fixture().adapter);
  const init = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'agent-wallet-system-muse');
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools.length, tools.length);
  assert.equal(tools.find((x) => x.name === 'wallet_list').annotations.readOnlyHint, true);
  assert.equal(tools.find((x) => x.name === 'evm_send_native').annotations.readOnlyHint, false);
});

test('Sepolia bootstrap creates once, verifies the wallet and applies conservative missing limits', async () => {
  const { adapter, state } = fixture();
  const server = createMuseMcpServer(adapter);
  const first = await server.callTool('wallet_bootstrap_testnet', { walletName: 'muse-sepolia' });
  const second = await server.callTool('wallet_bootstrap_testnet', { walletName: 'muse-sepolia' });
  assert.equal(first.walletCreated, true);
  assert.equal(second.walletCreated, false);
  assert.equal(first.portfolio.assets[0].balance, '0.5');
  assert.equal(state.policy.wallets['muse-sepolia'].networks['ethereum-sepolia'].maxPerTransaction.ETH, '0.01');
  assert.equal(state.policy.wallets['muse-sepolia'].networks['ethereum-sepolia'].dailySpendLimits.ETH, '0.03');
  assert.equal(state.calls.filter((x) => x[0] === 'create').length, 1);
});

test('transfer tools require policy and reject unknown networks', async () => {
  const { adapter, state } = fixture();
  const server = createMuseMcpServer(adapter);
  await server.callTool('evm_send_native', { walletName: 'muse', network: 'ethereum-sepolia', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001' });
  const call = state.calls.find((x) => x[0] === 'native');
  assert.equal(call[5].requirePolicy, true);
  await assert.rejects(() => server.callTool('evm_send_native', { walletName: 'muse', network: 'invalid', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001' }), /Unsupported EVM network/);
});

test('MCP output filter blocks private keys, mnemonics and binary values', () => {
  assert.throws(() => serializeResult({ privateKey: 'secret' }), /prohibited secret field/);
  assert.throws(() => serializeResult({ account: { mnemonic: 'alpha beta' } }), /prohibited secret field/);
  assert.throws(() => serializeResult({ raw: Buffer.from('secret') }), /binary material/);
});

test('MCP returns method-not-found and ignores notifications', async () => {
  const server = createMuseMcpServer(fixture().adapter);
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 9, method: 'resources/list' })).error.code, -32601);
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});
