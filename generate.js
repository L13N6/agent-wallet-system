'use strict';

const { ethers } = require('ethers');
const { saveWallet, ask } = require('./wallet-store');

function generateWallet(name, password) {
  const wallet = ethers.Wallet.createRandom();
  saveWallet(name, 'evm', wallet.privateKey, wallet.mnemonic.phrase, password);
  return { address: wallet.address };
}

async function main() {
  const name = process.argv[2];
  if (!name) throw new Error('Usage: node generate.js <wallet-name>');
  const password = await ask('Wallet-store password: ', true);
  if (password.length < 12) throw new Error('Password must contain at least 12 characters');
  if (password !== await ask('Repeat password: ', true)) throw new Error('Passwords do not match');
  const wallet = generateWallet(name, password);
  console.log('Address: ' + wallet.address);
  console.log('Back up the recovery phrase offline. It is never printed or exported by this command.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { generateWallet };
