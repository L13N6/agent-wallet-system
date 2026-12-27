'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMuseMcpServer, MESSAGE, tools } = require('../muse-mcp-server');

test('Muse profile exposes no local wallet tools', async () => {
  const server = createMuseMcpServer();
  const initialized = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(initialized.result.serverInfo.name, 'agent-wallet-system-muse-guard');
  const listed = await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(listed.result.tools, []);
  assert.deepEqual(tools, []);
});

test('Muse profile fails closed when a local signer tool is requested', async () => {
  const server = createMuseMcpServer();
  const response = await server.handle({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'evm_send_native', arguments: { walletName: 'test', amount: '1' } }
  });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /signerless/);
  assert.match(response.result.content[0].text, /TEE\/MPC signer/);
});

test('Muse guard has no wallet-store or agent-adapter dependency', () => {
  const source = require('node:fs').readFileSync(require.resolve('../muse-mcp-server'), 'utf8');
  assert.doesNotMatch(source, /require\(['"]\.\/wallet-store['"]\)/);
  assert.doesNotMatch(source, /require\(['"]\.\/agent-adapter['"]\)/);
  assert.match(MESSAGE, /outside the Muse workspace/);
});

test('Muse guard ignores MCP notifications', async () => {
  const server = createMuseMcpServer();
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});
