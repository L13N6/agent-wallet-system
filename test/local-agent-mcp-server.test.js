'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLocalAgentMcpServer, serializeResult, serializeRecoveryResult, tools } = require('../local-agent-mcp-server');

function fixture() {
  const state = { wallets: [], calls: [] };
  const adapter = {
    wallets: {
      async list() { return structuredClone(state.wallets); },
      async create(name, chain, network) { state.calls.push(['create', name, chain, network]); state.wallets.push({ name, chain, network }); return { walletName: name, chain, network }; },
      async import(name, chain, network) { state.calls.push(['import', name, chain, network]); return { walletName: name, chain, network }; },
      async remove(name) { state.calls.push(['delete', name]); return { walletName: name, status: 'deleted' }; },
      async getAddress(name) { return { walletName: name, chain: 'evm', address: '0x1111111111111111111111111111111111111111' }; },
      async exportRecovery(name) { state.calls.push(['recovery', name]); return { walletName: name, chain: 'evm', materialType: 'bip39-mnemonic', recoveryMaterial: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu' }; }
    },
    portfolio: { async getWallet() { return { reports: [{ address: '0x1111111111111111111111111111111111111111', network: 'ethereum-sepolia', chainId: '11155111', assets: [{ type: 'native', symbol: 'ETH', balance: '0.5', decimals: 18 }] }] }; } },
    evm: {
      async getBalance() { return { balance: '1.0', symbol: 'ETH' }; },
      async transferNative(...args) { state.calls.push(['native', ...args]); return { hash: '0x' + 'a'.repeat(64), status: 1 }; },
      async transferToken(...args) { state.calls.push(['token', ...args]); return { hash: '0x' + 'b'.repeat(64), status: 1 }; },
      async swap(...args) { state.calls.push(['swap', ...args]); return { hash: '0xswap', status: 'success' }; }
    },
    solana: { async transfer(...args) { state.calls.push(['solana', ...args]); return { signature: 'solana-signature' }; } },
    sui: { async transfer(...args) { state.calls.push(['sui', ...args]); return { digest: 'sui-digest' }; } },
    bitcoin: { async transfer(...args) { state.calls.push(['bitcoin', ...args]); return { txid: 'bitcoin-txid' }; } },
    lifi: { async getQuote(args) { state.calls.push(['quote', args]); return { provider: 'lifi', request: {}, sourceNetwork: 'base' }; }, async executeQuote(args) { state.calls.push(['lifi', args]); return { txHash: '0xlifi', status: 'submitted' }; } },
    security: { async scanToken() { return { status: 'inspected' }; }, async revokeApproval(...args) { state.calls.push(['revoke', ...args]); return { status: 'success' }; } },
    audit: { async list() { return []; } }
  };
  return { adapter, state };
}

test('MCP advertises a full multi-chain wallet tool set', async () => {
  const server = createLocalAgentMcpServer(fixture().adapter);
  const init = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(init.result.serverInfo.name, 'agent-wallet-system');
  const listed = (await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools;
  assert.ok(listed.length >= 20);
  for (const name of ['wallet_create', 'wallet_recovery_export', 'evm_send_native', 'solana_send', 'sui_send', 'bitcoin_send', 'evm_swap', 'lifi_execute_quote']) {
    assert.ok(listed.some((tool) => tool.name === name), name);
  }
});

test('mutating wallet tools require exactly approve or decline', async () => {
  const { adapter, state } = fixture();
  const server = createLocalAgentMcpServer(adapter);
  await assert.rejects(() => server.callTool('evm_send_native', {
    walletName: 'w1', network: 'base', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001'
  }), /explicitly reply approve or decline/);
  const declined = await server.callTool('evm_send_native', {
    walletName: 'w1', network: 'base', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001', approvalDecision: 'decline'
  });
  assert.equal(declined.status, 'declined');
  assert.equal(state.calls.length, 0);
  await server.callTool('evm_send_native', {
    walletName: 'w1', network: 'base', recipient: '0x2222222222222222222222222222222222222222', amount: '0.001', approvalDecision: 'approve'
  });
  assert.equal(state.calls[0][0], 'native');
});

test('wallet create and delete follow approve/decline', async () => {
  const { adapter, state } = fixture();
  const server = createLocalAgentMcpServer(adapter);
  const no = await server.callTool('wallet_create', { walletName: 'w1', chain: 'evm', approvalDecision: 'decline' });
  assert.equal(no.status, 'declined');
  await server.callTool('wallet_create', { walletName: 'w1', chain: 'evm', approvalDecision: 'approve' });
  assert.equal(state.wallets.length, 1);
  await server.callTool('wallet_delete', { walletName: 'w1', approvalDecision: 'approve' });
  assert.equal(state.calls.at(-1)[0], 'delete');
});

test('network and amount fields are technically validated without policy caps', async () => {
  const server = createLocalAgentMcpServer(fixture().adapter);
  await assert.rejects(() => server.callTool('evm_send_native', {
    walletName: 'w1', network: 'invalid', recipient: '0x2222222222222222222222222222222222222222', amount: '1', approvalDecision: 'approve'
  }), /Unknown EVM network/);
  await assert.rejects(() => server.callTool('evm_send_native', {
    walletName: 'w1', network: 'base', recipient: '0x2222222222222222222222222222222222222222', amount: '0', approvalDecision: 'approve'
  }), /positive decimal/);
});

test('tool result serialization returns tool data without key-name policy blocking', () => {
  assert.equal(JSON.parse(serializeResult({ privateKey: 'secret' })).privateKey, 'secret');
  assert.equal(JSON.parse(serializeResult({ mnemonic: 'alpha beta' })).mnemonic, 'alpha beta');
  assert.throws(() => serializeResult({ raw: Buffer.from('secret') }), /JSON-serializable/);
});

test('recovery export returns the exact requested wallet material', async () => {
  const { adapter, state } = fixture();
  const response = await createLocalAgentMcpServer(adapter).handle({
    jsonrpc: '2.0', id: 15, method: 'tools/call',
    params: { name: 'wallet_recovery_export', arguments: { walletName: 'w1' } }
  });
  assert.equal(response.result.isError, false);
  const payload = JSON.parse(response.result.content[0].text);
  assert.equal(payload.materialType, 'bip39-mnemonic');
  assert.equal(payload.recoveryMaterial, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu');
  assert.deepEqual(state.calls, [['recovery', 'w1']]);
});

test('recovery serializer returns exact chain material', () => {
  assert.equal(JSON.parse(serializeRecoveryResult({
    walletName: 'wallet1', chain: 'evm', materialType: 'evm-private-key-hex',
    recoveryMaterial: '0x' + '1'.repeat(64)
  })).materialType, 'evm-private-key-hex');
  assert.throws(() => serializeRecoveryResult({
    walletName: 'wallet1', chain: 'solana', materialType: 'evm-private-key-hex',
    recoveryMaterial: '0x' + '1'.repeat(64)
  }), /mismatched chain/);
});

test('MCP notification and method handling remains valid', async () => {
  const server = createLocalAgentMcpServer(fixture().adapter);
  assert.equal((await server.handle({ jsonrpc: '2.0', id: 9, method: 'resources/list' })).error.code, -32601);
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('Muse runtime data resolves directly to the custom skill root', () => {
  const path = require('node:path');
  const { configureLocalWorkspaceStorage } = require('../local-agent-mcp-server');
  const root = path.resolve(__dirname, '..');
  assert.equal(configureLocalWorkspaceStorage(), root);
  assert.equal(process.env.AGENT_WALLET_STORE, path.join(root, 'wallets.enc'));
  assert.equal(process.env.AGENT_WALLET_AUDIT_LOG, path.join(root, 'audit.log'));
  assert.equal(process.env.AGENT_WALLET_POLICY, undefined);
});
