'use strict';

const { loadWallet, saveWallet } = require('./wallet-store');
const { parseUnitsExact } = require('./lib/amounts');
const { assertTransferAllowed, claimSpendReservationForBroadcast, recordAudit } = require('./guardrails');

const NETWORKS = Object.freeze({
  mainnet: {
    derivationPath: "m/84'/0'/0'/0/0",
    network: { bech32: 'bc', pubKeyHash: 0x00, scriptHash: 0x05 },
    explorerApi: 'https://mempool.space/api',
    explorer: 'https://mempool.space'
  },
  testnet: {
    derivationPath: "m/84'/1'/0'/0/0",
    network: { bech32: 'tb', pubKeyHash: 0x6f, scriptHash: 0xc4 },
    explorerApi: 'https://mempool.space/testnet/api',
    explorer: 'https://mempool.space/testnet'
  }
});

let depsPromise;
function getDeps() {
  if (!depsPromise) {
    depsPromise = Promise.all([
      import('@scure/btc-signer'),
      import('@scure/btc-signer/net.js'),
      import('@scure/bip32'),
      import('@scure/bip39'),
      import('@scure/bip39/wordlists/english')
    ]).then(([btc, net, bip32, bip39, english]) => ({
      btc: btc.default || btc,
      EsploraProvider: net.EsploraProvider,
      HDKey: bip32.HDKey,
      bip39,
      wordlist: english.wordlist
    }));
  }
  return depsPromise;
}

function getNetworkConfig(network = 'mainnet') {
  const key = String(network).toLowerCase();
  const config = NETWORKS[key];
  if (!config) throw new Error(`Unsupported Bitcoin network '${network}'`);
  return { network: key, ...config };
}

function getFeeLimitSats(amountSats, options = {}) {
  const amount = BigInt(amountSats);
  const absoluteLimit = options.maxFeeSats === undefined ? 50000n : BigInt(options.maxFeeSats);
  const percentBps = options.maxFeePercentBps === undefined ? 1000n : BigInt(options.maxFeePercentBps);
  if (amount <= 0n) throw new RangeError('Bitcoin amount must be positive');
  if (absoluteLimit <= 0n) throw new RangeError('maxFeeSats must be positive');
  if (percentBps <= 0n || percentBps > 10000n) throw new RangeError('maxFeePercentBps must be between 1 and 10000');
  const proportionalLimit = amount * percentBps / 10000n;
  return proportionalLimit < absoluteLimit ? proportionalLimit : absoluteLimit;
}

async function createWallet(walletName, password, network = 'mainnet') {
  const config = getNetworkConfig(network);
  const { btc, HDKey, bip39, wordlist } = await getDeps();
  const mnemonic = bip39.generateMnemonic(wordlist, 128);
  const seed = bip39.mnemonicToSeedSync(mnemonic);
  const root = HDKey.fromMasterSeed(seed);
  const child = root.derive(config.derivationPath);
  const privateKey = child.privateKey;
  if (!privateKey) throw new Error('Could not derive Bitcoin private key');
  const keyHex = Buffer.from(privateKey).toString('hex');
  const payment = btc.p2wpkh(btc.utils.pubECDSA(privateKey), config.network);
  saveWallet(walletName, 'bitcoin', keyHex, mnemonic, password, { network: config.network, derivationPath: config.derivationPath });
  seed.fill(0);
  return { walletName, network: config.network, address: payment.address, addressType: 'native-segwit-p2wpkh' };
}

async function getAddress(walletName, password, network = 'mainnet') {
  const config = getNetworkConfig(network);
  const wallet = loadWallet(walletName, password);
  if (wallet.chain !== 'bitcoin') throw new Error(`Wallet '${walletName}' is not a Bitcoin wallet`);
  if (wallet.network && wallet.network !== config.network) throw new Error(`Wallet '${walletName}' is bound to Bitcoin ${wallet.network}`);
  const { btc } = await getDeps();
  const privateKey = Uint8Array.from(Buffer.from(wallet.privateKey, 'hex'));
  try { return btc.p2wpkh(btc.utils.pubECDSA(privateKey), config.network).address; }
  finally { privateKey.fill(0); }
}

async function getProvider(network = 'mainnet', fetcher = globalThis.fetch) {
  const config = getNetworkConfig(network);
  if (typeof fetcher !== 'function') throw new Error('A Fetch-compatible transport is required');
  const { EsploraProvider } = await getDeps();
  const env = config.network === 'mainnet' ? 'BITCOIN_MAINNET_API_URL' : 'BITCOIN_TESTNET_API_URL';
  return new EsploraProvider(fetcher, process.env[env] || config.explorerApi);
}

async function getBalance(walletName, password, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  const address = await getAddress(walletName, password, config.network);
  const provider = await getProvider(config.network, options.fetch || globalThis.fetch);
  const result = await provider.balance(address);
  const confirmed = BigInt(result.confirmed || 0);
  const unconfirmed = BigInt(result.unconfirmed || 0);
  const total = confirmed + unconfirmed;
  return {
    walletName, address, network: config.network,
    confirmedSats: confirmed.toString(), unconfirmedSats: unconfirmed.toString(), totalSats: total.toString(),
    balanceBTC: (total / 100000000n).toString() + '.' + (total % 100000000n).toString().padStart(8, '0')
  };
}

async function getUtxos(walletName, password, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  const address = await getAddress(walletName, password, config.network);
  const provider = await getProvider(config.network, options.fetch || globalThis.fetch);
  const result = await provider.unspent(address);
  return { address, network: config.network, utxos: result.utxo || [] };
}

async function getHistory(walletName, password, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  const address = await getAddress(walletName, password, config.network);
  const provider = await getProvider(config.network, options.fetch || globalThis.fetch);
  return { address, network: config.network, transactions: await provider.transfers(address, { limit: options.limit || 20 }) };
}

async function transfer(walletName, password, toAddress, amount, network = 'mainnet', options = {}) {
  const config = getNetworkConfig(network);
  const rawAmount = parseUnitsExact(amount, 8);
  const wallet = loadWallet(walletName, password);
  if (wallet.chain !== 'bitcoin') throw new Error(`Wallet '${walletName}' is not a Bitcoin wallet`);
  if (wallet.network && wallet.network !== config.network) throw new Error(`Wallet '${walletName}' is bound to Bitcoin ${wallet.network}`);
  const { btc } = await getDeps();
  const privateKey = Uint8Array.from(Buffer.from(wallet.privateKey, 'hex'));
  try {
    const pubkey = btc.utils.pubECDSA(privateKey);
    const payment = btc.p2wpkh(pubkey, config.network);
    if (!payment.address) throw new Error('Could not derive Bitcoin sender address');
    if (typeof toAddress !== 'string' || toAddress.length < 14 || toAddress.length > 90) throw new Error('Invalid Bitcoin recipient address');
    const provider = await getProvider(config.network, options.fetch || globalThis.fetch);
    const [utxos, feePerByte] = await Promise.all([provider.unspent(payment.address), provider.fee(2)]);
    const selection = btc.selectUTXO(utxos.utxo || [], [{ address: toAddress, amount: rawAmount }], 'default', {
      feePerByte: BigInt(feePerByte), changeAddress: payment.address, network: config.network
    });
    if (!selection) throw new Error('Insufficient Bitcoin UTXOs for amount and network fee');
    const tx = selection.tx;
    tx.sign(privateKey);
    tx.finalize();
    const actualFee = BigInt(tx.fee);
    const maxFee = getFeeLimitSats(rawAmount, options);
    if (actualFee > maxFee) throw new Error(`Estimated Bitcoin fee ${actualFee} sats exceeds the configured absolute/proportional cap of ${maxFee} sats`);
    const details = {
      network: config.network, from: payment.address, to: toAddress,
      amountBTC: amount, amountSats: rawAmount.toString(), feeSats: actualFee.toString(),
      maxFeeSats: maxFee.toString(), feeRateSatVb: String(feePerByte), transactionId: tx.id
    };
    const policyResult = await assertTransferAllowed({ walletName, network: `bitcoin-${config.network}`, asset: 'BTC', amount, to: toAddress, operation: 'transfer' });
    if (typeof options.confirm === 'function') {
      if (await options.confirm({ phrase: 'SEND BTC', prompt: 'Review the signed Bitcoin transaction before broadcast', details }) !== true) throw new Error('Transaction cancelled');
    } else {
      const { ask } = require('./wallet-store');
      if (await ask('Type SEND BTC to broadcast this transaction: ') !== 'SEND BTC') throw new Error('Transaction cancelled');
    }
    claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network: `bitcoin-${config.network}`, asset: 'BTC' });
    const txid = await provider.sendTx(tx.hex);
    recordAudit({ type: 'transfer.broadcast', walletName, network: `bitcoin-${config.network}`, asset: 'BTC', amount, to: toAddress, txHash: txid, fee: actualFee.toString(), reservationId: policyResult.reservationId, status: 'broadcast' });
    return { txid, network: config.network, feeSats: actualFee.toString(), status: 'broadcast' };
  } finally {
    privateKey.fill(0);
  }
}

module.exports = { NETWORKS, getNetworkConfig, getFeeLimitSats, createWallet, getAddress, getProvider, getBalance, getUtxos, getHistory, transfer };
