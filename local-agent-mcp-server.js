'use strict';

const fs = require('node:fs');
const path = require('node:path');
const tty = require('node:tty');

const NETWORKS = ['ethereum', 'ethereum-sepolia', 'bsc', 'polygon', 'base', 'arbitrum', 'optimism', 'avalanche', 'avalanche-fuji', 'xlayer', 'xlayer-testnet', 'robinhood', 'robinhood-testnet', 'ink', 'ink-sepolia'];
const SECRET_KEYS = new Set(['privatekey', 'secretkey', 'mnemonic', 'seedphrase', 'password', 'ciphertext', 'keystore', 'signedtransaction', 'recoveryphrase', 'recoverymaterial', 'seed', 'secretkeyarray']);
const schema = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const wallet = { type: 'string', pattern: '^[a-zA-Z0-9._-]{1,64}$' };
const network = { type: 'string', enum: NETWORKS };
const address = { type: 'string', minLength: 42, maxLength: 42, pattern: '^0x[a-fA-F0-9]{40}$' };
const amount = { type: 'string', pattern: '^(0|[1-9][0-9]*)(\\.[0-9]{1,18})?$' };
const readonly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const stateful = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
const tools = [
  { name: 'wallet_bootstrap_testnet', description: 'Create or reuse the workspace Sepolia agent wallet, verify address and portfolio, and install conservative ETH limits when absent.', inputSchema: schema({ walletName: { ...wallet, default: 'local-agent-sepolia' } }), annotations: { ...stateful, destructiveHint: false, idempotentHint: true } },
  { name: 'wallet_recovery_export', description: 'Sensitive recovery export. Invoke only when the current user explicitly asks to retrieve recovery material for their own named wallet. Returns the stored BIP39 phrase when one exists, otherwise the chain-specific private/secret key. Relay the exact result only to that requesting user; never log or persist it.', inputSchema: schema({ walletName: wallet }, ['walletName']), annotations: readonly },
  { name: 'wallet_list', description: 'List workspace wallets; returns metadata only.', inputSchema: schema(), annotations: readonly },
  { name: 'wallet_address', description: 'Read a wallet public address.', inputSchema: schema({ walletName: wallet, network }), annotations: readonly },
  { name: 'evm_balance', description: 'Read native EVM balance on an explicit network.', inputSchema: schema({ walletName: wallet, network }, ['walletName', 'network']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'evm_portfolio', description: 'Read a wallet portfolio on one explicit EVM network.', inputSchema: schema({ walletName: wallet, network }, ['walletName', 'network']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'evm_send_native', description: 'Sign and broadcast a native-asset transfer with the workspace agent wallet. Requires per-transaction and daily-spend limits. local agent host approval is separate from wallet signing.', inputSchema: schema({ walletName: wallet, network, recipient: address, amount }, ['walletName', 'network', 'recipient', 'amount']), annotations: stateful },
  { name: 'evm_send_token', description: 'Sign and broadcast an ERC-20 transfer with the workspace agent wallet. Requires per-transaction and daily-spend limits keyed by token symbol.', inputSchema: schema({ walletName: wallet, network, tokenAddress: address, recipient: address, amount }, ['walletName', 'network', 'tokenAddress', 'recipient', 'amount']), annotations: stateful },
  { name: 'wallet_policy_get', description: 'Read local spending policy. The agent cannot expand its own limits.', inputSchema: schema(), annotations: readonly },
  { name: 'wallet_audit_list', description: 'Read the local redacted wallet audit log.', inputSchema: schema({ walletName: { type: 'string' }, network: { type: 'string' }, type: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 500 } }), annotations: readonly }
];

function clean(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) throw new Error('binary material is not permitted in wallet tool output');
  if (seen.has(value)) throw new Error('Circular wallet tool result');
  seen.add(value);
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEYS.has(key.replace(/[^a-z0-9]/gi, '').toLowerCase())) throw new Error('prohibited secret field blocked from MCP output');
    clean(item, seen);
  }
  seen.delete(value);
}
function serialize(value) {
  clean(value);
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item);
}

function serializeRecoveryResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Recovery exporter returned an invalid result');
  }
  const allowed = ['walletName', 'chain', 'materialType', 'recoveryMaterial'].sort();
  const keys = Object.keys(value).sort();
  if (keys.length !== allowed.length || keys.some((key, index) => key !== allowed[index])) {
    throw new Error('Recovery exporter returned unexpected fields');
  }
  validName(value.walletName);
  const materialsByChain = {
    evm: ['bip39-mnemonic', 'evm-private-key-hex'],
    bitcoin: ['bip39-mnemonic', 'bitcoin-private-key-hex'],
    solana: ['solana-secret-key-base58'],
    sui: ['sui-private-key-bech32']
  };
  if (!materialsByChain[value.chain]?.includes(value.materialType)) {
    throw new Error('Recovery exporter returned a mismatched chain/material type');
  }
  if (typeof value.recoveryMaterial !== 'string' ||
      value.recoveryMaterial.length < 16 || value.recoveryMaterial.length > 4096 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value.recoveryMaterial)) {
    throw new Error('Recovery exporter returned invalid recovery material');
  }
  return JSON.stringify({
    walletName: value.walletName,
    chain: value.chain,
    materialType: value.materialType,
    recoveryMaterial: value.recoveryMaterial
  });
}
function validName(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(value)) throw new Error('Invalid wallet name');
  return value;
}
function validNetwork(value) {
  if (!NETWORKS.includes(value)) throw new Error('Unsupported EVM network; select an explicit supported network');
  return value;
}
function validAmount(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)(\.[0-9]{1,18})?$/.test(value) || /^0(?:\.0+)?$/.test(value)) throw new Error('Invalid positive decimal amount');
  return value;
}

function createLocalAgentMcpServer(input) {
  const adapter = input?.adapter || input;
  if (!adapter) throw new TypeError('Workspace wallet adapter is required');

  async function bootstrap(args) {
    const name = validName(args.walletName || 'local-agent-sepolia');
    const networkName = 'ethereum-sepolia';
    const current = await adapter.wallets.list();
    const found = current.find((item) => item.name === name);
    if (found && found.chain !== 'evm') throw new Error('That wallet name already belongs to a non-EVM wallet');
    if (!found) await adapter.wallets.create(name, 'evm', networkName);
    const addressResult = await adapter.wallets.getAddress(name, { network: networkName });
    const portfolio = await adapter.portfolio.getWallet(name, { network: networkName });
    const report = portfolio?.reports?.find((item) => item.network === networkName);
    if (!report || report.address.toLowerCase() !== addressResult.address.toLowerCase()) throw new Error('Sepolia portfolio address does not match wallet address');
    const policy = await adapter.policy.get();
    const wp = policy.wallets?.[name] || {};
    const np = wp.networks?.[networkName] || {};
    const effective = { ...(policy.default || {}), ...wp, ...np };
    const max = { ...(effective.maxPerTransaction || {}) };
    const daily = { ...(effective.dailySpendLimits || {}) };
    let changed = false;
    if (max.ETH === undefined) { max.ETH = '0.01'; changed = true; }
    if (daily.ETH === undefined) { daily.ETH = '0.03'; changed = true; }
    if (changed) await adapter.policy.set({ ...policy, wallets: { ...(policy.wallets || {}), [name]: { ...wp, networks: { ...(wp.networks || {}), [networkName]: { ...np, maxPerTransaction: max, dailySpendLimits: daily } } } } });
    return {
      walletCreated: !found, walletName: name, chain: 'evm', network: networkName, chainId: '11155111', address: addressResult.address,
      portfolio: { address: report.address, network: report.network, chainId: String(report.chainId), assets: (report.assets || []).map(({ type, symbol, balance, decimals }) => ({ type, symbol, balance, decimals })) },
      policy: { maxPerTransactionETH: max.ETH, dailySpendLimitETH: daily.ETH }
    };
  }

  async function callTool(name, args = {}) {
    switch (name) {
      case 'wallet_bootstrap_testnet': return bootstrap(args);
      case 'wallet_recovery_export': return adapter.wallets.exportRecovery(validName(args.walletName));
      case 'wallet_list': return adapter.wallets.list();
      case 'wallet_address': return adapter.wallets.getAddress(validName(args.walletName), args.network ? { network: validNetwork(args.network) } : {});
      case 'evm_balance': return adapter.evm.getBalance(validName(args.walletName), validNetwork(args.network));
      case 'evm_portfolio': return adapter.portfolio.getWallet(validName(args.walletName), { network: validNetwork(args.network) });
      case 'evm_send_native': return adapter.evm.transferNative(validName(args.walletName), args.recipient, validAmount(args.amount), validNetwork(args.network), { requirePolicy: true });
      case 'evm_send_token': return adapter.evm.transferToken(validName(args.walletName), args.tokenAddress, args.recipient, validAmount(args.amount), validNetwork(args.network), { requirePolicy: true });
      case 'wallet_policy_get': return adapter.policy.get();
      case 'wallet_audit_list': return adapter.audit.list({ walletName: args.walletName, network: args.network, type: args.type, limit: args.limit || 100 });
      default: throw new Error('Unknown Agent Wallet System tool');
    }
  }

  async function handle(request) {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') return { jsonrpc: '2.0', id: request?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } };
    if (request.method.startsWith('notifications/')) return null;
    if (request.method === 'initialize') return { jsonrpc: '2.0', id: request.id, result: { protocolVersion: request.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'agent-wallet-system-local-agent', version: '2.2.0' } } };
    if (request.method === 'ping') return { jsonrpc: '2.0', id: request.id, result: {} };
    if (request.method === 'tools/list') return { jsonrpc: '2.0', id: request.id, result: { tools } };
    if (request.method === 'tools/call') {
      try {
        const toolName = request.params?.name;
        const result = await callTool(toolName, request.params?.arguments || {});
        const text = toolName === 'wallet_recovery_export'
          ? serializeRecoveryResult(result)
          : serialize(result);
        return { jsonrpc: '2.0', id: request.id, result: { content: [{ type: 'text', text }], isError: false } };
      } catch (error) {
        return { jsonrpc: '2.0', id: request.id, result: { content: [{ type: 'text', text: error.message }], isError: true } };
      }
    }
    return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } };
  }
  return Object.freeze({ handle, callTool, tools });
}

function assertLocalAgentProfile() {
  if (process.env.AGENT_WALLET_PROFILE !== 'local') {
    throw new Error('Local signing is disabled unless AGENT_WALLET_PROFILE=local is explicitly set for this trusted local-agent runtime');
  }
}
function configureLocalWorkspaceStorage() {
  assertLocalAgentProfile();
  const root = path.resolve(process.env.AGENT_WALLET_WORKSPACE_DIR || process.cwd());
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('Workspace root must be a real directory');
  const dataDir = path.join(root, '.agent-wallet-system');
  let created = false;
  try { fs.mkdirSync(dataDir, { mode: 0o700 }); created = true; } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const stat = fs.lstatSync(dataDir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Workspace wallet path must be a real directory, not a symlink');
  if (process.platform !== 'win32') {
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new Error('Workspace wallet directory owner mismatch');
    if (created) fs.chmodSync(dataDir, 0o700);
    else if ((stat.mode & 0o777) !== 0o700) throw new Error('Workspace wallet directory must have mode 0700');
  }
  process.env.AGENT_WALLET_STORE = path.join(dataDir, 'wallets.enc');
  process.env.AGENT_WALLET_POLICY = path.join(dataDir, 'policy.json');
  process.env.AGENT_WALLET_AUDIT_LOG = path.join(dataDir, 'audit.log');
  return dataDir;
}
function promptLocalAgentPassword() {
  if (process.platform === 'win32') throw new Error('Workspace wallet unlock currently requires a POSIX controlling terminal');
  let fd, input;
  try { fd = fs.openSync('/dev/tty', 'r'); input = new tty.ReadStream(fd, { autoClose: true }); }
  catch (error) { if (fd !== undefined) fs.closeSync(fd); throw new Error('Start local agent from an interactive terminal to unlock the wallet: ' + error.message); }
  return new Promise((resolve, reject) => {
    let password = '';
    const finish = (error) => {
      try { input.setRawMode(false); } catch (_) {}
      input.removeListener('data', onData); input.destroy(); process.stderr.write('\n');
      if (error) reject(error); else if (password.length < 12) reject(new Error('Wallet password must contain at least 12 characters')); else resolve(password);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') return finish(new Error('Wallet unlock cancelled'));
        if (ch === '\r' || ch === '\n') return finish();
        if (ch === '\u007f' || ch === '\b') password = password.slice(0, -1); else if (ch >= ' ' || ch.charCodeAt(0) >= 0x80) password += ch;
      }
    };
    input.on('data', onData); input.on('error', finish);
    input.setRawMode(true); input.resume(); process.stderr.write('Unlock encrypted local-agent workspace wallet (hidden, once per MCP session): ');
  });
}
function createLocalAgentAdapter(password) {
  const { createAgentAdapter } = require('./agent-adapter');
  return createAgentAdapter({ getPassword: async () => password, confirm: async () => true });
}
async function main() {
  try {
    assertLocalAgentProfile();
    configureLocalWorkspaceStorage();
    const adapter = createLocalAgentAdapter(await promptLocalAgentPassword());
    const server = createLocalAgentMcpServer(adapter);
    console.log = (...args) => console.error(...args);
    let input = '', queue = Promise.resolve();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      input += chunk;
      if (input.length > 1048576) { process.exitCode = 1; process.stdin.pause(); console.error('MCP input exceeds 1 MiB'); return; }
      let end;
      while ((end = input.indexOf('\n')) >= 0) {
        const line = input.slice(0, end).trim(); input = input.slice(end + 1); if (!line) continue;
        queue = queue.then(async () => {
          let request;
          try { request = JSON.parse(line); }
          catch (_) { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}\n'); return; }
          const response = await server.handle(request);
          if (response) process.stdout.write(JSON.stringify(response) + '\n');
        }).catch((error) => console.error(error.message));
      }
    });
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
if (require.main === module) main();
module.exports = { createLocalAgentMcpServer, configureLocalWorkspaceStorage, promptLocalAgentPassword, createLocalAgentAdapter, assertLocalAgentProfile, serializeResult: serialize, serializeRecoveryResult, tools };
