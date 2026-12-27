'use strict';

const { Keypair } = require('@solana/web3.js');
const { saveWallet, ask } = require('./wallet-store');

async function generateSolanaWallet(name, password) {
  const keypair = await Keypair.generate();
  saveWallet(name, 'solana', JSON.stringify(Array.from(keypair.secretKey)), null, password);
  return { address: keypair.publicKey.toBase58() };
}

async function main() {
  const name = process.argv[2];
  if (!name) throw new Error('Usage: node generate-solana.js <wallet-name>');
  const password = await ask('Wallet-store password: ', true);
  if (password.length < 12) throw new Error('Password must contain at least 12 characters');
  if (password !== await ask('Repeat password: ', true)) throw new Error('Passwords do not match');
  const wallet = await generateSolanaWallet(name, password);
  console.log('Address: ' + wallet.address);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { generateSolanaWallet };
