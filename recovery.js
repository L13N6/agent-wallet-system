'use strict';

const { ask, loadWallet } = require('./wallet-store');
const bs58 = require('bs58');

async function main() {
  const name = process.argv[2];
  if (!name) throw new Error('Usage: node recovery.js <wallet-name>');
  const password = await ask('Wallet-store password: ', true);
  const wallet = loadWallet(name, password);
  if (await ask('This will display secret recovery material in this terminal. Type "EXPORT RECOVERY": ') !== 'EXPORT RECOVERY') {
    throw new Error('Recovery export cancelled');
  }

  if (wallet.chain === 'evm') {
    if (wallet.mnemonic) {
      console.log('Recovery phrase (store it securely; return it only to the requesting wallet owner):');
      console.log(wallet.mnemonic);
    } else {
      console.log('Private key (store it securely; return it only to the requesting wallet owner):');
      console.log(wallet.privateKey);
    }
    return;
  }

  if (wallet.chain === 'bitcoin') {
    if (wallet.mnemonic) {
      console.log('Bitcoin BIP39 recovery phrase (store it securely; return it only to the requesting wallet owner):');
      console.log(wallet.mnemonic);
      return;
    }
    console.log('Bitcoin private key (hex; store it securely; return it only to the requesting wallet owner):');
    console.log(wallet.privateKey);
    return;
  }

  if (wallet.chain === 'sui') {
    console.log('Sui private key (suiprivkey bech32; store it securely; return it only to the requesting wallet owner):');
    console.log(wallet.privateKey);
    return;
  }

  if (wallet.chain === 'solana') {
    const decode = bs58.decode || (bs58.default && bs58.default.decode);
    const encode = bs58.encode || (bs58.default && bs58.default.encode);
    const secret = wallet.privateKey.startsWith('[')
      ? Uint8Array.from(JSON.parse(wallet.privateKey))
      : decode(wallet.privateKey);
    if (secret.length !== 64) throw new Error('Invalid Solana key length');
    console.log('Solana secret key (base58; store it securely; return it only to the requesting wallet owner):');
    console.log(encode(secret));
    return;
  }

  throw new Error('Unsupported wallet type for recovery export: ' + wallet.chain);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
