'use strict';

const { loadWallet, saveWallet } = require('./wallet-store');
const { parseUnitsExact } = require('./lib/amounts');
const { assertTransferAllowed, claimSpendReservationForBroadcast, recordAudit } = require('./guardrails');

const NETWORKS = Object.freeze({
  mainnet: {
    chainIdentifier: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S',
    rpcEnv: 'SUI_MAINNET_RPC_URL',
    rpc: 'https://fullnode.mainnet.sui.io:443'
  },
  testnet: {
    chainIdentifier: '69WiPg3DAQiwdxfncX6wYQ2siKwAe6L9BZthQea3JNMD',
    rpcEnv: 'SUI_TESTNET_RPC_URL',
    rpc: 'https://fullnode.testnet.sui.io:443'
  }
});

let sdkPromise;
function getSdk() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import('@mysten/sui/grpc'),
      import('@mysten/sui/keypairs/ed25519'),
      import('@mysten/sui/transactions')
    ]).then(([grpc, keypairs, transactions]) => ({
      SuiGrpcClient: grpc.SuiGrpcClient,
      Ed25519Keypair: keypairs.Ed25519Keypair,
      Transaction: transactions.Transaction
    }));
  }
  return sdkPromise;
}

function getNetworkConfig(network = 'mainnet') {
  const key = String(network).toLowerCase();
  const config = NETWORKS[key];
  if (!config) throw new Error(`Unsupported Sui network '${network}'`);
  return { network: key, ...config };
}

async function getClient(network = 'mainnet', rpcUrl) {
  const config = getNetworkConfig(network);
  const { SuiGrpcClient } = await getSdk();
  const client = new SuiGrpcClient({
    network: config.network,
    baseUrl: rpcUrl || process.env[config.rpcEnv] || config.rpc,
    timeout: 15000
  });
  const { chainIdentifier } = await client.getChainIdentifier();
  if (chainIdentifier !== config.chainIdentifier) throw new Error(`Sui RPC chain identifier mismatch for ${config.network}`);
  return client;
}

function loadSigner(walletName, password, network) {
  const wallet = loadWallet(walletName, password);
  if (wallet.chain !== 'sui') throw new Error(`Wallet '${walletName}' is not a Sui wallet`);
  if (wallet.network && wallet.network !== network) throw new Error(`Wallet '${walletName}' is bound to Sui ${wallet.network}, not ${network}`);
  return getSdk().then(({ Ed25519Keypair }) => Ed25519Keypair.fromSecretKey(wallet.privateKey));
}

async function createWallet(walletName, password, network = 'mainnet') {
  const config = getNetworkConfig(network);
  const { Ed25519Keypair } = await getSdk();
  const keypair = new Ed25519Keypair();
  saveWallet(walletName, 'sui', keypair.getSecretKey(), null, password, { network: config.network, derivationPath: 'sui-ed25519' });
  return { walletName, network: config.network, address: keypair.toSuiAddress() };
}

function formatUnits(value, decimals = 9) {
  const raw = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const fraction = (raw % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

async function getBalance(walletName, password, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  const [client, signer] = await Promise.all([getClient(config.network, options.rpcUrl), loadSigner(walletName, password, config.network)]);
  const owner = signer.toSuiAddress();
  const { balance } = await client.getBalance({ owner, coinType: '0x2::sui::SUI' });
  return { walletName, address: owner, network: config.network, balance: formatUnits(balance.balance, 9), mist: balance.balance, symbol: 'SUI' };
}

async function getObjects(walletName, password, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  const [client, signer] = await Promise.all([getClient(config.network, options.rpcUrl), loadSigner(walletName, password, config.network)]);
  const owner = signer.toSuiAddress();
  const objects = [];
  let cursor;
  do {
    const page = await client.listOwnedObjects({ owner, cursor, limit: options.limit || 50 });
    objects.push(...(page.objects || []));
    cursor = page.hasNextPage ? page.cursor : null;
  } while (cursor && objects.length < (options.maxObjects || 500));
  return { address: owner, network: config.network, objects, truncated: Boolean(cursor) };
}

async function transfer(walletName, password, toAddress, amount, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  if (typeof toAddress !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(toAddress)) throw new Error('Recipient must be a full 32-byte Sui address');
  const rawAmount = parseUnitsExact(amount, 9);
  const [client, signer, { Transaction }] = await Promise.all([
    getClient(config.network, options.rpcUrl), loadSigner(walletName, password, config.network), getSdk()
  ]);
  const from = signer.toSuiAddress();
  const tx = new Transaction();
  tx.setSender(from);
  if (options.gasBudget !== undefined) tx.setGasBudget(BigInt(options.gasBudget));
  tx.transferObjects([tx.coin({ balance: rawAmount })], toAddress.toLowerCase());
  const simulation = await client.simulateTransaction({ transaction: tx, include: { effects: true, balanceChanges: true } });
  const simulationFailed = Boolean(
    simulation.$kind === 'FailedTransaction' ||
    simulation.FailedTransaction ||
    simulation.Transaction?.effects?.status?.success === false
  );
  const simulationWarning = simulationFailed
    ? (simulation.FailedTransaction?.status?.error?.message || simulation.Transaction?.effects?.status?.error || 'Simulation reported a failure; the user may still approve execution.')
    : null;
  const policyResult = await assertTransferAllowed({ walletName, network: `sui-${config.network}`, asset: 'SUI', amount, to: toAddress.toLowerCase(), operation: 'transfer' });
  const details = { network: config.network, from, to: toAddress.toLowerCase(), asset: 'SUI', amount, gasBudget: options.gasBudget ? String(options.gasBudget) : 'SDK-estimated', simulationWarning };
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase: 'SEND SUI', prompt: 'Review the simulated Sui transfer', details }) !== true) throw new Error('Transaction cancelled');
  } else {
    const { ask } = require('./wallet-store');
    if (await ask('Type approve or decline: ') !== 'approve') throw new Error('User declined the transaction');
  }
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network: `sui-${config.network}`, asset: 'SUI' });
  const result = await client.signAndExecuteTransaction({ signer, transaction: tx, include: { effects: true, balanceChanges: true } });
  const executed = result.Transaction ?? result.FailedTransaction;
  if (!executed || !executed.status?.success) throw new Error(`Sui transfer failed: ${executed?.status?.error?.message || 'unknown execution failure'}`);
  recordAudit({ type: 'transfer.broadcast', walletName, network: `sui-${config.network}`, asset: 'SUI', amount, to: toAddress.toLowerCase(), txHash: executed.digest, reservationId: policyResult.reservationId, status: 'success' });
  return { digest: executed.digest, network: config.network, from, to: toAddress.toLowerCase(), amount, status: 'success' };
}

module.exports = { NETWORKS, getNetworkConfig, getClient, createWallet, getBalance, getObjects, transfer, formatUnits };
