'use strict';

const { ethers } = require('ethers');
const { loadWallet, listWallets, saveWallet, deleteWallet } = require('./wallet-store');

function list(password) {
  return listWallets(password);
}

async function getAddress(walletName, password, options = {}) {
  const wallet = loadWallet(walletName, password);
  if (wallet.chain === 'evm') return { walletName, chain: 'evm', address: new ethers.Wallet(wallet.privateKey).address };
  if (wallet.chain === 'solana') {
    const { Keypair } = require('@solana/web3.js');
    const bs58 = require('bs58');
    const secret = wallet.privateKey.startsWith('[') ? Uint8Array.from(JSON.parse(wallet.privateKey)) : (bs58.decode || bs58.default.decode)(wallet.privateKey);
    if (secret.length !== 64) throw new Error('Invalid Solana secret-key length');
    return { walletName, chain: 'solana', address: Keypair.fromSecretKey(secret).publicKey.toBase58() };
  }
  if (wallet.chain === 'sui') {
    const { Ed25519Keypair } = await import('@mysten/sui/keypairs/ed25519');
    const keypair = Ed25519Keypair.fromSecretKey(wallet.privateKey);
    return { walletName, chain: 'sui', address: keypair.toSuiAddress(), network: wallet.network || null };
  }
  if (wallet.chain === 'bitcoin') {
    const bitcoin = require('./bitcoin');
    const network = options.network || wallet.network || 'mainnet';
    return { walletName, chain: 'bitcoin', address: await bitcoin.getAddress(walletName, password, network), network };
  }
  throw new Error(`Unsupported wallet chain '${wallet.chain}'`);
}

function importEvmPrivateKey(walletName, privateKey, password) {
  const key = new ethers.Wallet(privateKey);
  saveWallet(walletName, 'evm', key.privateKey, null, password);
  return { walletName, chain: 'evm', address: key.address };
}

function importSolanaSecretKey(walletName, secretInput, password) {
  const { Keypair } = require('@solana/web3.js');
  const bs58 = require('bs58');
  const secret = typeof secretInput === 'string' && secretInput.trim().startsWith('[')
    ? Uint8Array.from(JSON.parse(secretInput))
    : (bs58.decode || bs58.default.decode)(String(secretInput).trim());
  if (secret.length !== 64) throw new Error('Solana secret key must decode to 64 bytes');
  const pair = Keypair.fromSecretKey(secret);
  saveWallet(walletName, 'solana', JSON.stringify(Array.from(secret)), null, password);
  secret.fill(0);
  return { walletName, chain: 'solana', address: pair.publicKey.toBase58() };
}

async function importSuiSecretKey(walletName, secretInput, password, network = 'mainnet') {
  const { Ed25519Keypair } = await import('@mysten/sui/keypairs/ed25519');
  const keypair = Ed25519Keypair.fromSecretKey(String(secretInput).trim());
  saveWallet(walletName, 'sui', keypair.getSecretKey(), null, password, { network, derivationPath: 'sui-ed25519' });
  return { walletName, chain: 'sui', network, address: keypair.toSuiAddress() };
}

async function importBitcoinMnemonic(walletName, mnemonicInput, password, network = 'mainnet') {
  const bitcoin = require('./bitcoin');
  const config = bitcoin.getNetworkConfig(network);
  const mnemonic = String(mnemonicInput || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!mnemonic) throw new Error('A Bitcoin BIP39 mnemonic is required');
  const [{ HDKey }, bip39Module, englishModule, btcModule] = await Promise.all([
    import('@scure/bip32'), import('@scure/bip39'), import('@scure/bip39/wordlists/english'), import('@scure/btc-signer')
  ]);
  const bip39 = bip39Module.default || bip39Module;
  const wordlist = englishModule.wordlist;
  const btc = btcModule.default || btcModule;
  if (!bip39.validateMnemonic(mnemonic, wordlist)) throw new Error('Invalid Bitcoin BIP39 English recovery phrase');
  const seed = bip39.mnemonicToSeedSync(mnemonic);
  let privateKey;
  try {
    const root = HDKey.fromMasterSeed(seed);
    const child = root.derive(config.derivationPath);
    privateKey = child.privateKey;
    if (!privateKey) throw new Error('Could not derive Bitcoin private key from mnemonic');
    const keyHex = Buffer.from(privateKey).toString('hex');
    const address = btc.p2wpkh(btc.utils.pubECDSA(privateKey), config.network).address;
    saveWallet(walletName, 'bitcoin', keyHex, mnemonic, password, { network: config.network, derivationPath: config.derivationPath });
    return { walletName, chain: 'bitcoin', network: config.network, address, addressType: 'native-segwit-p2wpkh' };
  } finally {
    if (privateKey) privateKey.fill(0);
    seed.fill(0);
  }
}

function exportRecoveryMaterial(walletName, password) {
  const wallet = loadWallet(walletName, password);
  let materialType;
  let recoveryMaterial;
  if (wallet.chain === 'evm') {
    if (typeof wallet.mnemonic === 'string' && wallet.mnemonic.trim()) {
      materialType = 'bip39-mnemonic';
      recoveryMaterial = wallet.mnemonic.trim();
    } else {
      materialType = 'evm-private-key-hex';
      recoveryMaterial = wallet.privateKey;
    }
  } else if (wallet.chain === 'bitcoin') {
    if (typeof wallet.mnemonic === 'string' && wallet.mnemonic.trim()) {
      materialType = 'bip39-mnemonic';
      recoveryMaterial = wallet.mnemonic.trim();
    } else {
      materialType = 'bitcoin-private-key-hex';
      recoveryMaterial = wallet.privateKey;
    }
  } else if (wallet.chain === 'solana') {
    const bs58 = require('bs58');
    const decode = bs58.decode || (bs58.default && bs58.default.decode);
    const encode = bs58.encode || (bs58.default && bs58.default.encode);
    const secret = wallet.privateKey.startsWith('[')
      ? Uint8Array.from(JSON.parse(wallet.privateKey))
      : decode(wallet.privateKey);
    if (secret.length !== 64) throw new Error('Invalid Solana secret-key length');
    try {
      materialType = 'solana-secret-key-base58';
      recoveryMaterial = encode(secret);
    } finally {
      secret.fill(0);
    }
  } else if (wallet.chain === 'sui') {
    materialType = 'sui-private-key-bech32';
    recoveryMaterial = wallet.privateKey;
  } else {
    throw new Error('Unsupported wallet chain for recovery export');
  }
  if (typeof recoveryMaterial !== 'string' || recoveryMaterial.length < 16) {
    throw new Error('Wallet recovery material is missing or invalid');
  }
  return { walletName, chain: wallet.chain, materialType, recoveryMaterial };
}

function remove(walletName, password) {
  deleteWallet(walletName, password);
  return { walletName, status: 'deleted' };
}

module.exports = { list, getAddress, importEvmPrivateKey, importSolanaSecretKey, importSuiSecretKey, importBitcoinMnemonic, exportRecoveryMaterial, remove };
