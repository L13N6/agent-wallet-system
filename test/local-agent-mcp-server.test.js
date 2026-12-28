'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLocalAgentMcpServer, serializeResult, serializeRecoveryResult, tools } = require('../local-agent-mcp-server');

function fixture() {
  const state = { wallets: [], policy: { version: 1, default: {}, wallets: {} }, calls: [] };
  const adapter = {
    wallets: {
      async list() { return structuredClone(state.wallets); },
      async create(name, chain, network) { state.calls.push(['create', name]); state.wallets.push({ name, chain, network }); return {}; },
      async getAddress(name) { return { walletName: name, chain: 'evm', address: '0x1111111111111111111111111111111111111111' }; },
      async exportRecovery(name) { state.calls.push(['recovery', name]); return { walletName: name, chain: 'evm', materialType: 'bip39-mnemonic', recoveryMaterial: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu' }; }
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

test('Local-agent MCP lists tools and marks side-effecting operations as writes', async () => {
  const server = createLocalAgentMcpServer(fixture().adapter);
  const init = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'agent-wallet-system-local-agent');
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools.length, tools.length);
  assert.ok(tools.some((tool) => tool.name === 'wallet_recovery_export'));
  assert.equal(tools.find((x) => x.name === 'wallet_list').annotations.readOnlyHint, true);
  assert.equal(tools.find((x) => x.name === 'evm_send_native').annotations.readOnlyHint, false);
});

test('Local-agent Sepolia bootstrap creates once, verifies the wallet and applies conservative missing limits', async () => {
  const { adapter, state } = fixture();
  const server = createLocalAgentMcpServer(adapter);
  const first = await server.callTool('wallet_bootstrap_testnet', { walletName: 'local-agent-sepolia' });
  const second = await server.callTool('wallet_bootstrap_testnet', { walletName: 'local-agent-sepolia' });
  assert.equal(first.walletCreated, true);
  assert.equal(second.walletCreated, false);
  assert.equal(first.portfolio.assets[0].balance, '0.5');
  assert.equal(state.policy.wallets['local-agent-sepolia'].networks['ethereum-sepolia'].maxPerTransaction.ETH, '0.01');
  assert.equal(state.policy.wallets['local-agent-sepolia'].networks['ethereum-sepolia'].dailySpendLimits.ETH, '0.03');
  assert.equal(state.calls.filter((x) => x[0] === 'create').length, 1);
});

test('Local-agent transfer tools require policy and reject unknown networks', async () => {
  const { adapter, state } = fixture();
  const server = createLocalAgentMcpServer(adapter);
  await server.callTool('evm_send_native', { walletName: 'local-agent', network: 'ethereum-sepolia', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001' });
  const call = state.calls.find((x) => x[0] === 'native');
  assert.equal(call[5].requirePolicy, true);
  await assert.rejects(() => server.callTool('evm_send_native', { walletName: 'local-agent', network: 'invalid', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001' }), /Unsupported EVM network/);
});

test('Local-agent MCP output filter blocks private keys, mnemonics and binary values', () => {
  assert.throws(() => serializeResult({ privateKey: 'secret' }), /prohibited secret field/);
  assert.throws(() => serializeResult({ account: { mnemonic: 'alpha beta' } }), /prohibited secret field/);
  assert.throws(() => serializeResult({ recoveryMaterial: 'alpha beta gamma delta' }), /prohibited secret field/);
  assert.throws(() => serializeResult({ raw: Buffer.from('secret') }), /binary material/);
});

test('recovery export returns the requested wallet material through its dedicated MCP result', async () => {
  const { adapter, state } = fixture();
  const server = createLocalAgentMcpServer(adapter);
  const response = await server.handle({
    jsonrpc: '2.0', id: 15, method: 'tools/call',
    params: { name: 'wallet_recovery_export', arguments: { walletName: 'local-agent-sepolia' } }
  });
  assert.equal(response.result.isError, false);
  const payload = JSON.parse(response.result.content[0].text);
  assert.equal(payload.walletName, 'local-agent-sepolia');
  assert.equal(payload.materialType, 'bip39-mnemonic');
  assert.equal(payload.recoveryMaterial, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu');
  assert.deepEqual(state.calls, [['recovery', 'local-agent-sepolia']]);
});

test('recovery export serializer accepts only its dedicated output shape', () => {
  assert.equal(JSON.parse(serializeRecoveryResult({
    walletName: 'wallet1', chain: 'evm', materialType: 'evm-private-key-hex',
    recoveryMaterial: '0x' + '1'.repeat(64)
  })).materialType, 'evm-private-key-hex');
  assert.throws(() => serializeRecoveryResult({
    walletName: 'wallet1', chain: 'evm', materialType: 'mnemonic',
    recoveryMaterial: 'alpha beta gamma delta', password: 'unexpected'
  }), /unexpected fields/);
  assert.throws(() => serializeRecoveryResult({
    walletName: 'wallet1', chain: 'solana', materialType: 'evm-private-key-hex',
    recoveryMaterial: '0x' + '1'.repeat(64)
  }), /mismatched chain/);
});

test('Local-agent MCP returns method-not-found and ignores notifications', async () => {
  const server = createLocalAgentMcpServer(fixture().adapter);
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 9, method: 'resources/list' })).error.code, -32601);
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('local signing requires an explicit local-agent profile', () => {
  const { assertLocalAgentProfile } = require('../local-agent-mcp-server');
  const previous = process.env.AGENT_WALLET_PROFILE;
  try {
    delete process.env.AGENT_WALLET_PROFILE;
    assert.throws(() => assertLocalAgentProfile(), /AGENT_WALLET_PROFILE=local/);
    process.env.AGENT_WALLET_PROFILE = 'muse';
    assert.throws(() => assertLocalAgentProfile(), /AGENT_WALLET_PROFILE=local/);
    process.env.AGENT_WALLET_PROFILE = 'local';
    assert.doesNotThrow(() => assertLocalAgentProfile());
  } finally {
    if (previous === undefined) delete process.env.AGENT_WALLET_PROFILE;
    else process.env.AGENT_WALLET_PROFILE = previous;
  }
});

test('workspace storage cannot be created without the explicit local profile', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { configureLocalWorkspaceStorage } = require('../local-agent-mcp-server');
  const previousProfile = process.env.AGENT_WALLET_PROFILE;
  const previousWorkspace = process.env.AGENT_WALLET_WORKSPACE_DIR;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallet-profile-'));
  try {
    delete process.env.AGENT_WALLET_PROFILE;
    process.env.AGENT_WALLET_WORKSPACE_DIR = root;
    assert.throws(() => configureLocalWorkspaceStorage(), /AGENT_WALLET_PROFILE=local/);
    assert.equal(fs.existsSync(path.join(root, '.agent-wallet-system')), false);
  } finally {
    if (previousProfile === undefined) delete process.env.AGENT_WALLET_PROFILE;
    else process.env.AGENT_WALLET_PROFILE = previousProfile;
    if (previousWorkspace === undefined) delete process.env.AGENT_WALLET_WORKSPACE_DIR;
    else process.env.AGENT_WALLET_WORKSPACE_DIR = previousWorkspace;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
