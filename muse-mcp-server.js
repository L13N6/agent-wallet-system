'use strict';

const MESSAGE = [
  'Agent Wallet System Muse profile is signerless.',
  'Workspace-local encrypted wallet signing is disabled for Muse.',
  'Do not register local-agent-mcp-server.js in Muse or create a local wallet for this profile.',
  'A Muse transaction integration requires an independent TEE/MPC signer whose private keys remain outside the Muse workspace and agent-controlled processes.',
  'This repository does not bundle a provider-specific TEE/MPC signer.'
].join(' ');

const tools = Object.freeze([]);

function createMuseMcpServer() {
  async function handle(request) {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return { jsonrpc: '2.0', id: request?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } };
    }
    if (request.method.startsWith('notifications/')) return null;
    if (request.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id: request.id,
        result: {
          protocolVersion: request.params?.protocolVersion || '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'agent-wallet-system-muse-guard', version: '2.2.0' }
        }
      };
    }
    if (request.method === 'ping') return { jsonrpc: '2.0', id: request.id, result: {} };
    if (request.method === 'tools/list') return { jsonrpc: '2.0', id: request.id, result: { tools: [] } };
    if (request.method === 'tools/call') {
      return {
        jsonrpc: '2.0',
        id: request.id,
        result: { content: [{ type: 'text', text: MESSAGE }], isError: true }
      };
    }
    return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } };
  }
  return Object.freeze({ handle, tools });
}

function main() {
  process.stderr.write(MESSAGE + '\n');
  process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { createMuseMcpServer, MESSAGE, tools };
