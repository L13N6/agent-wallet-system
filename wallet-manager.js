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

function remove(walletName, password) {
  deleteWallet(walletName, password);
  return { walletName, status: 'deleted' };
}

module.exports = { list, getAddress, importEvmPrivateKey, importSolanaSecretKey, importSuiSecretKey, remove };
