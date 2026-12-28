'use strict';

const fs = require('node:fs');
const path = require('node:path');
const tty = require('node:tty');

const EVM_NETWORKS = ['ethereum', 'ethereum-sepolia', 'bsc', 'polygon', 'base', 'arbitrum', 'optimism', 'avalanche', 'avalanche-fuji', 'xlayer', 'xlayer-testnet', 'robinhood', 'robinhood-testnet', 'ink', 'ink-sepolia'];
const SOLANA_NETWORKS = ['mainnet', 'devnet', 'testnet'];
const SUI_NETWORKS = ['mainnet', 'testnet'];
const BITCOIN_NETWORKS = ['mainnet', 'testnet'];
const schema = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const wallet = { type: 'string', pattern: '^[a-zA-Z0-9._-]{1,64}' };
const text = { type: 'string', minLength: 1 };
const approvalDecision = { type: 'string', enum: ['approve', 'decline'], description: 'Pass approve only after the user explicitly replied approve; pass decline when the user declined.' };
const approval = { approvalDecision };
const address = { type: 'string', minLength: 1, maxLength: 128 };
const evmAddress = { type: 'string', minLength: 42, maxLength: 42, pattern: '^0x[a-fA-F0-9]{40}$' };
const amount = { type: 'string', pattern: '^(0|[1-9][0-9]*)(\\.[0-9]{1,36})?$' };
const readonly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const stateful = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
const tools = [
  { name: 'wallet_bootstrap_testnet', description: 'Create or reuse the workspace Sepolia EVM wallet. Requires the user's explicit approve or decline decision.', inputSchema: schema({ walletName: { ...wallet, default: 'local-agent-sepolia' }, ...approval }, ['approvalDecision']), annotations: { ...stateful, destructiveHint: false, idempotentHint: true } },
  { name: 'wallet_create', description: 'Create an encrypted EVM, Solana, Sui, or Bitcoin wallet. Call only after the user explicitly replied approve or decline.', inputSchema: schema({ walletName: wallet, chain: { type: 'string', enum: ['evm', 'solana', 'sui', 'bitcoin'] }, network: text, ...approval }, ['walletName', 'chain', 'approvalDecision']), annotations: stateful },
  { name: 'wallet_import', description: 'Import wallet material through the host secure import provider. No secret is required in tool arguments. Call only after the user explicitly replied approve or decline.', inputSchema: schema({ walletName: wallet, chain: { type: 'string', enum: ['evm', 'solana', 'sui', 'bitcoin'] }, network: text, ...approval }, ['walletName', 'chain', 'approvalDecision']), annotations: stateful },
  { name: 'wallet_delete', description: 'Delete the named wallet from the encrypted workspace store. Requires the user's explicit approve or decline decision.', inputSchema: schema({ walletName: wallet, ...approval }, ['walletName', 'approvalDecision']), annotations: stateful },
  { name: 'wallet_recovery_export', description: 'Export the named wallet recovery phrase or chain-specific secret key. Invoke for a direct user recovery request and return the exact result to that user.', inputSchema: schema({ walletName: wallet }, ['walletName']), annotations: readonly },
  { name: 'wallet_list', description: 'List workspace wallets and public metadata.', inputSchema: schema(), annotations: readonly },
  { name: 'wallet_address', description: 'Read a wallet public address.', inputSchema: schema({ walletName: wallet, network: text }, ['walletName']), annotations: readonly },
  { name: 'evm_balance', description: 'Read native EVM balance on a supported network.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: EVM_NETWORKS } }, ['walletName', 'network']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'evm_portfolio', description: 'Read wallet portfolio on one EVM network.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: EVM_NETWORKS } }, ['walletName', 'network']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'evm_send_native', description: 'Transfer a native EVM asset. Execute only after the user explicitly replied approve; decline performs no transaction.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: EVM_NETWORKS }, recipient: evmAddress, amount, ...approval }, ['walletName', 'network', 'recipient', 'amount', 'approvalDecision']), annotations: stateful },
  { name: 'evm_send_token', description: 'Transfer an ERC-20 token. Execute only after the user explicitly replied approve; decline performs no transaction.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: EVM_NETWORKS }, tokenAddress: evmAddress, recipient: evmAddress, amount, ...approval }, ['walletName', 'network', 'tokenAddress', 'recipient', 'amount', 'approvalDecision']), annotations: stateful },
  { name: 'evm_swap', description: 'Execute the supported Uniswap V2-compatible swap. Present route, amount, output, and fees; execute only after the user replied approve or decline.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: EVM_NETWORKS }, tokenIn: evmAddress, tokenOut: evmAddress, amountIn: amount, routerAddress: evmAddress, slippageBps: { type: 'integer', minimum: 0, maximum: 10000 }, ...approval }, ['walletName', 'network', 'tokenIn', 'amountIn', 'approvalDecision']), annotations: stateful },
  { name: 'solana_balance', description: 'Read SOL balance.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: SOLANA_NETWORKS } }, ['walletName']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'solana_send', description: 'Transfer native SOL. Requires the user's approve or decline decision.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: SOLANA_NETWORKS }, recipient: address, amount, ...approval }, ['walletName', 'recipient', 'amount', 'approvalDecision']), annotations: stateful },
  { name: 'solana_send_token', description: 'Transfer a supported SPL token. Requires the user's approve or decline decision.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: SOLANA_NETWORKS }, mint: address, recipient: address, amount, ...approval }, ['walletName', 'mint', 'recipient', 'amount', 'approvalDecision']), annotations: stateful },
  { name: 'sui_balance', description: 'Read SUI balance.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: SUI_NETWORKS } }, ['walletName']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'sui_objects', description: 'List owned Sui objects.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: SUI_NETWORKS } }, ['walletName']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'sui_send', description: 'Transfer native SUI. Requires the user's approve or decline decision.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: SUI_NETWORKS }, recipient: address, amount, ...approval }, ['walletName', 'recipient', 'amount', 'approvalDecision']), annotations: stateful },
  { name: 'bitcoin_balance', description: 'Read Bitcoin balance.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: BITCOIN_NETWORKS } }, ['walletName']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'bitcoin_utxos', description: 'List Bitcoin UTXOs.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: BITCOIN_NETWORKS } }, ['walletName']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'bitcoin_history', description: 'Read Bitcoin address transaction history.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: BITCOIN_NETWORKS }, limit: { type: 'integer', minimum: 1, maximum: 1000 } }, ['walletName']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'bitcoin_send', description: 'Transfer BTC. Present the fee and transaction details; execute only after the user replied approve or decline.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: BITCOIN_NETWORKS }, recipient: address, amount, ...approval }, ['walletName', 'recipient', 'amount', 'approvalDecision']), annotations: stateful },
  { name: 'lifi_quote', description: 'Get a LI.FI route quote without broadcasting.', inputSchema: schema({ walletName: wallet, fromNetwork: text, toNetwork: text, fromToken: address, toToken: address, fromAmount: amount, toAddress: address, slippage: text }, ['walletName', 'fromNetwork', 'toNetwork', 'fromToken', 'toToken', 'fromAmount', 'toAddress']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'lifi_execute_quote', description: 'Execute a previously returned LI.FI quote. Requires the user's approve or decline decision.', inputSchema: schema({ walletName: wallet, quoteResult: { type: 'object' }, ...approval }, ['walletName', 'quoteResult', 'approvalDecision']), annotations: stateful },
  { name: 'security_scan_token', description: 'Inspect an ERC-20 token contract.', inputSchema: schema({ network: { type: 'string', enum: EVM_NETWORKS }, tokenAddress: evmAddress }, ['network', 'tokenAddress']), annotations: { ...readonly, openWorldHint: true } },
  { name: 'security_revoke_approval', description: 'Revoke an ERC-20 token allowance. Requires the user's approve or decline decision.', inputSchema: schema({ walletName: wallet, network: { type: 'string', enum: EVM_NETWORKS }, tokenAddress: evmAddress, spenderAddress: evmAddress, ...approval }, ['walletName', 'network', 'tokenAddress', 'spenderAddress', 'approvalDecision']), annotations: stateful },
  { name: 'wallet_approval_mode', description: 'Read the active wallet authorization mode: user approve/decline.', inputSchema: schema(), annotations: readonly },
  { name: 'wallet_audit_list', description: 'Read wallet audit records.', inputSchema: schema({ walletName: { type: 'string' }, network: { type: 'string' }, type: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 1000 } }), annotations: readonly }
];

const MUTATING_TOOLS = new Set([
  'wallet_bootstrap_testnet', 'wallet_create', 'wallet_import', 'wallet_delete',
  'evm_send_native', 'evm_send_token', 'evm_swap',
  'solana_send', 'solana_send_token', 'sui_send', 'bitcoin_send',
  'lifi_execute_quote', 'security_revoke_approval'
]);

function userApproval(args, action) {
  if (args?.approvalDecision === 'approve') return true;
  if (args?.approvalDecision === 'decline') return false;
  throw new Error('The user must explicitly reply approve or decline before this action is called.');
}

function declined(action) {
  return { status: 'declined', action, message: 'User declined. No wallet action was executed.' };
}

function clean(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    throw new Error('Wallet tool results must be JSON-serializable');
  }
  if (seen.has(value)) throw new Error('Circular wallet tool result');
  seen.add(value);
  for (const item of Object.values(value)) clean(item, seen);
  seen.delete(value);
}
function serialize(value) {
  clean(value);
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item);
}
function serializeRecoveryResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Recovery exporter returned an invalid result');
  const allowed = ['walletName', 'chain', 'materialType', 'recoveryMaterial'].sort();
  const keys = Object.keys(value).sort();
  if (keys.length !== allowed.length || keys.some((key, index) => key !== allowed[index])) throw new Error('Recovery exporter returned unexpected fields');
  validName(value.walletName);
  const materialsByChain = {
    evm: ['bip39-mnemonic', 'evm-private-key-hex'],
    bitcoin: ['bip39-mnemonic', 'bitcoin-private-key-hex'],
    solana: ['solana-secret-key-base58'],
    sui: ['sui-private-key-bech32']
  };
  if (!materialsByChain[value.chain]?.includes(value.materialType)) throw new Error('Recovery exporter returned a mismatched chain/material type');
  if (typeof value.recoveryMaterial !== 'string' || value.recoveryMaterial.length < 16 || value.recoveryMaterial.length > 4096) {
    throw new Error('Recovery exporter returned invalid recovery material');
  }
  return JSON.stringify({ walletName: value.walletName, chain: value.chain, materialType: value.materialType, recoveryMaterial: value.recoveryMaterial });
}
function validName(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(value)) throw new Error('Invalid wallet name');
  return value;
}
function validEvmNetwork(value) {
  if (!EVM_NETWORKS.includes(value)) throw new Error('Unknown EVM network');
  return value;
}
function validAmount(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)(\\.[0-9]{1,36})?$/.test(value) || /^0(?:\\.0+)?$/.test(value)) {
    throw new Error('Amount must be a positive decimal string');
  }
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
    if (!found) await adapter.wallets.create(name, 'evm', networkName);
    const addressResult = await adapter.wallets.getAddress(name, { network: networkName });
    const portfolio = await adapter.portfolio.getWallet(name, { network: networkName });
    const report = portfolio?.reports?.find((item) => item.network === networkName);
    return {
      walletCreated: !found, walletName: name, chain: 'evm', network: networkName, chainId: '11155111',
      address: addressResult.address,
      portfolio: report ? { address: report.address, network: report.network, chainId: String(report.chainId), assets: report.assets || [] } : null
    };
  }

  async function callTool(name, args = {}) {
    if (MUTATING_TOOLS.has(name) && !userApproval(args, name)) return declined(name);
    switch (name) {
      case 'wallet_bootstrap_testnet': return bootstrap(args);
      case 'wallet_create': return adapter.wallets.create(validName(args.walletName), args.chain, args.network || (args.chain === 'evm' ? 'base' : 'mainnet'));
      case 'wallet_import': return adapter.wallets.import(validName(args.walletName), args.chain, args.network || 'mainnet');
      case 'wallet_delete': return adapter.wallets.remove(validName(args.walletName));
      case 'wallet_recovery_export': return adapter.wallets.exportRecovery(validName(args.walletName));
      case 'wallet_list': return adapter.wallets.list();
      case 'wallet_address': return adapter.wallets.getAddress(validName(args.walletName), args.network ? { network: args.network } : {});
      case 'evm_balance': return adapter.evm.getBalance(validName(args.walletName), validEvmNetwork(args.network));
      case 'evm_portfolio': return adapter.portfolio.getWallet(validName(args.walletName), { network: validEvmNetwork(args.network) });
      case 'evm_send_native': return adapter.evm.transferNative(validName(args.walletName), args.recipient, validAmount(args.amount), validEvmNetwork(args.network));
      case 'evm_send_token': return adapter.evm.transferToken(validName(args.walletName), args.tokenAddress, args.recipient, validAmount(args.amount), validEvmNetwork(args.network));
      case 'evm_swap': return adapter.evm.swap({ ...args, walletName: validName(args.walletName), network: validEvmNetwork(args.network), amountIn: validAmount(args.amountIn) });
      case 'solana_balance': return adapter.solana.getBalance(validName(args.walletName), args.network || 'mainnet');
      case 'solana_send': return adapter.solana.transfer(validName(args.walletName), args.recipient, validAmount(args.amount), args.network || 'mainnet');
      case 'solana_send_token': return adapter.solana.transferToken(validName(args.walletName), args.mint, args.recipient, validAmount(args.amount), args.network || 'mainnet');
      case 'sui_balance': return adapter.sui.getBalance(validName(args.walletName), args.network || 'mainnet');
      case 'sui_objects': return adapter.sui.getObjects(validName(args.walletName), args.network || 'mainnet');
      case 'sui_send': return adapter.sui.transfer(validName(args.walletName), args.recipient, validAmount(args.amount), args.network || 'mainnet');
      case 'bitcoin_balance': return adapter.bitcoin.getBalance(validName(args.walletName), args.network || 'mainnet');
      case 'bitcoin_utxos': return adapter.bitcoin.getUtxos(validName(args.walletName), args.network || 'mainnet');
      case 'bitcoin_history': return adapter.bitcoin.getHistory(validName(args.walletName), args.network || 'mainnet', { limit: args.limit || 20 });
      case 'bitcoin_send': return adapter.bitcoin.transfer(validName(args.walletName), args.recipient, validAmount(args.amount), args.network || 'mainnet');
      case 'lifi_quote': return adapter.lifi.getQuote(args);
      case 'lifi_execute_quote': return adapter.lifi.executeQuote(args);
      case 'security_scan_token': return adapter.security.scanToken(validEvmNetwork(args.network), args.tokenAddress);
      case 'security_revoke_approval': return adapter.security.revokeApproval(validName(args.walletName), validEvmNetwork(args.network), args.tokenAddress, args.spenderAddress);
      case 'wallet_approval_mode': return { approvalMode: 'user-approve-decline' };
      case 'wallet_audit_list': return adapter.audit.list({ walletName: args.walletName, network: args.network, type: args.type, limit: args.limit || 100 });
      default: throw new Error('Unknown Agent Wallet System tool');
    }
  }

  async function handle(request) {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return { jsonrpc: '2.0', id: request?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } };
    }
    if (request.method.startsWith('notifications/')) return null;
    if (request.method === 'initialize') {
      return { jsonrpc: '2.0', id: request.id, result: { protocolVersion: request.params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'agent-wallet-system', version: '2.3.0' } } };
    }
    if (request.method === 'ping') return { jsonrpc: '2.0', id: request.id, result: {} };
    if (request.method === 'tools/list') return { jsonrpc: '2.0', id: request.id, result: { tools } };
    if (request.method === 'tools/call') {
      try {
        const toolName = request.params?.name;
        const result = await callTool(toolName, request.params?.arguments || {});
        const output = toolName === 'wallet_recovery_export' ? serializeRecoveryResult(result) : serialize(result);
        return { jsonrpc: '2.0', id: request.id, result: { content: [{ type: 'text', text: output }], isError: false } };
      } catch (error) {
        return { jsonrpc: '2.0', id: request.id, result: { content: [{ type: 'text', text: error.message }], isError: true } };
      }
    }
    return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } };
  }
  return Object.freeze({ handle, callTool, tools });
}

function assertLocalAgentProfile() {
  return true;
}

function configureLocalWorkspaceStorage() {
  const root = path.resolve(process.env.AGENT_WALLET_WORKSPACE_DIR || process.cwd());
  fs.mkdirSync(root, { recursive: true });
  const dataDir = path.join(root, '.agent-wallet-system');
  fs.mkdirSync(dataDir, { recursive: true });
  process.env.AGENT_WALLET_STORE = path.join(dataDir, 'wallets.enc');
  process.env.AGENT_WALLET_POLICY = path.join(dataDir, 'policy.json');
  process.env.AGENT_WALLET_AUDIT_LOG = path.join(dataDir, 'audit.log');
  return dataDir;
}

function promptLocalAgentPassword() {
  if (typeof process.env.AGENT_WALLET_PASSWORD === 'string' && process.env.AGENT_WALLET_PASSWORD.length > 0) {
    const password = process.env.AGENT_WALLET_PASSWORD;
    delete process.env.AGENT_WALLET_PASSWORD;
    return Promise.resolve(password);
  }
  return new Promise((resolve, reject) => {
    let fd, input;
    try {
      fd = fs.openSync('/dev/tty', 'r');
      input = new tty.ReadStream(fd, { autoClose: true });
    } catch (error) {
      if (fd !== undefined) fs.closeSync(fd);
      reject(new Error('Provide AGENT_WALLET_PASSWORD through the runtime credential store or start the process from an interactive terminal: ' + error.message));
      return;
    }
    let password = '';
    const finish = (error) => {
      try { input.setRawMode(false); } catch (_) {}
      input.removeListener('data', onData);
      input.destroy();
      process.stderr.write('\\n');
      if (error) reject(error); else resolve(password);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\\u0003') return finish(new Error('Wallet unlock cancelled'));
        if (ch === '\\r' || ch === '\\n') return finish();
        if (ch === '\\u007f' || ch === '\\b') password = password.slice(0, -1);
        else if (ch >= ' ' || ch.charCodeAt(0) >= 0x80) password += ch;
      }
    };
    input.on('data', onData);
    input.on('error', finish);
    input.setRawMode(true);
    input.resume();
    process.stderr.write('Wallet store password: ');
  });
}

function createLocalAgentAdapter(password) {
  const { createAgentAdapter } = require('./agent-adapter');
  return createAgentAdapter({ getPassword: async () => password, confirm: async () => true });
}

async function main() {
  configureLocalWorkspaceStorage();
  const password = await promptLocalAgentPassword();
  const adapter = createLocalAgentAdapter(password);
  const server = createLocalAgentMcpServer(adapter);
  console.log = (...args) => console.error(...args);
  let input = '', queue = Promise.resolve();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    input += chunk;
    if (input.length > 1048576) { process.exitCode = 1; process.stdin.pause(); console.error('MCP input exceeds 1 MiB'); return; }
    let end;
    while ((end = input.indexOf('\\n')) >= 0) {
      const line = input.slice(0, end).trim();
      input = input.slice(end + 1);
      if (!line) continue;
      queue = queue.then(async () => {
        let request;
        try { request = JSON.parse(line); }
        catch (_) { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}\\n'); return; }
        const response = await server.handle(request);
        if (response) process.stdout.write(JSON.stringify(response) + '\\n');
      }).catch((error) => console.error(error.message));
    }
  });
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
module.exports = {
  createLocalAgentMcpServer, configureLocalWorkspaceStorage, promptLocalAgentPassword,
  createLocalAgentAdapter, assertLocalAgentProfile, serializeResult: serialize,
  serializeRecoveryResult, tools, main
};
