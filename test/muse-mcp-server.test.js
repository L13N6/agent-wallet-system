'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMuseMcpServer, tools } = require('../muse-mcp-server');

function fixture() {
  const calls = [];
  return {
    calls,
    wallets: {
      async list() { return []; },
      async exportRecovery(walletName) { return { walletName, chain: 'evm', materialType: 'evm-private-key-hex', recoveryMaterial: '0x' + '1'.repeat(64) }; }
    },
    evm: {
      async transferNative(...args) { calls.push(args); return { txHash: '0xtx', status: 'submitted' }; }
    }
  };
}

test('Muse exposes the Agent Wallet System workspace wallet tools', async () => {
  const adapter = fixture();
  const server = createMuseMcpServer(adapter);
  const initialized = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(initialized.result.serverInfo.name, 'agent-wallet-system');
  const listed = (await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools;
  assert.deepEqual(listed, tools);
  assert.ok(listed.some((tool) => tool.name === 'wallet_recovery_export'));
  assert.ok(listed.some((tool) => tool.name === 'evm_send_native'));
});

test('Muse writes require the user's exact approve/decline decision', async () => {
  const adapter = fixture();
  const server = createMuseMcpServer(adapter);
  const decline = await server.callTool('evm_send_native', {
    walletName: 'w1', network: 'base', recipient: '0x2222222222222222222222222222222222222222', amount: '1', approvalDecision: 'decline'
  });
  assert.equal(decline.status, 'declined');
  assert.equal(adapter.calls.length, 0);
  await server.callTool('evm_send_native', {
    walletName: 'w1', network: 'base', recipient: '0x2222222222222222222222222222222222222222', amount: '1', approvalDecision: 'approve'
  });
  assert.equal(adapter.calls.length, 1);
});

test('Muse MCP ignores MCP notifications', async () => {
  const server = createMuseMcpServer(fixture());
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});
