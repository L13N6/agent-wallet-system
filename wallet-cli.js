'use strict';

const { ask } = require('./wallet-store');

function usage() {
  console.log([
    'Agent Wallet CLI',
    '',
    'EVM:',
    '  node wallet-cli.js evm balance <wallet> [network]',
    '  node wallet-cli.js evm send-native <wallet> <network> <to> <amount>',
    '  node wallet-cli.js evm send-token <wallet> <network> <token> <to> <amount>',
    '  node wallet-cli.js evm swap <wallet> <network> <tokenIn> <amount> [router]',
    '',
    'Solana:',
    '  node wallet-cli.js solana balance <wallet> [network]',
    '  node wallet-cli.js solana send <wallet> <network> <to> <amount>',
    '  node wallet-cli.js solana send-token <wallet> <network> <mint> <to> <amount>',
    '',
    'Sui: node wallet-cli.js sui create|balance|objects|send ...',
    'Bitcoin: node wallet-cli.js bitcoin create|balance|utxos|history|send ...',
    'Wallets: node wallet-cli.js wallets create|list|address|remove|import-evm|import-solana|import-sui|import-bitcoin ...',
    'Portfolio: node wallet-cli.js portfolio wallet <wallet> [network]',
    'LI.FI: node wallet-cli.js lifi status <txHash> <fromNetwork> [toNetwork]',
    'Security: node wallet-cli.js security token <network> <tokenAddress> | revoke <wallet> <network> <token> <spender>',
    'Audit: node wallet-cli.js audit list [wallet] [network] [type]',
    'Policy: node wallet-cli.js policy show',
    '',
    'Recovery:',
    '  node recovery.js <wallet>'
  ].join('\n'));
}

async function main() {
  const [family, action, ...args] = process.argv.slice(2);
  if (!family || !action || action === '--help' || action === 'help') return usage();

  if (family === 'evm') {
    const evm = require('./evm');
    if (action === 'balance') {
      const [wallet, network = 'base'] = args;
      if (!wallet) return usage();
      const password = await ask('Wallet-store password: ', true);
      console.log(JSON.stringify(await evm.getBalance(wallet, password, network), null, 2));
      return;
    }

    const [wallet, network, ...rest] = args;
    if (!wallet || !network) return usage();
    if (!['send-native', 'send-token', 'swap'].includes(action)) return usage();
    const password = await ask('Wallet-store password: ', true);
    if (action === 'send-native') {
      const [to, amount] = rest;
      if (!to || !amount) return usage();
      console.log(JSON.stringify(await evm.transferNative(wallet, password, to, amount, network), null, 2));
      return;
    }
    if (action === 'send-token') {
      const [token, to, amount] = rest;
      if (!token || !to || !amount) return usage();
      console.log(JSON.stringify(await evm.transferToken(wallet, password, token, to, amount, network), null, 2));
      return;
    }
    const [tokenIn, amount, router] = rest;
    if (!tokenIn || !amount) return usage();
    const { swap } = require('./uniswap-swap');
    console.log(JSON.stringify(await swap({ walletName: wallet, password, network, tokenIn, amountIn: amount, routerAddress: router }), null, 2));
    return;
  }

  if (family === 'solana') {
    const solana = require('./solana');
    if (action === 'balance') {
      const [wallet, network = 'mainnet'] = args;
      if (!wallet) return usage();
      const password = await ask('Wallet-store password: ', true);
      console.log(JSON.stringify(await solana.getBalance(wallet, password, network), null, 2));
      return;
    }

    const [wallet, network, ...rest] = args;
    if (!wallet || !network) return usage();
    if (!['send', 'send-token'].includes(action)) return usage();
    const password = await ask('Wallet-store password: ', true);
    if (action === 'send') {
      const [to, amount] = rest;
      if (!to || !amount) return usage();
      console.log(JSON.stringify(await solana.transfer(wallet, password, to, amount, network), null, 2));
      return;
    }
    const [mint, to, amount] = rest;
    if (!mint || !to || !amount) return usage();
    console.log(JSON.stringify(await solana.transferToken(wallet, password, mint, to, amount, network), null, 2));
    return;
  }


  if (family === 'wallets') {
    const walletStore = require('./wallet-store');
    const manager = require('./wallet-manager');
    if (action === 'create') {
      const [chain, walletName, network] = args;
      if (!chain || !walletName || !['evm', 'solana', 'sui', 'bitcoin'].includes(chain)) return usage();
      const password = await ask('Wallet-store password: ', true);
      if (password !== await ask('Repeat password: ', true)) throw new Error('Wallet passwords must match');
      if (await ask('Type approve or decline: ') !== 'approve') throw new Error('User declined wallet creation');
      let result;
      if (chain === 'evm') result = require('./generate').generateWallet(walletName, password);
      else if (chain === 'solana') result = await require('./generate-solana').generateSolanaWallet(walletName, password);
      else if (chain === 'sui') result = await require('./sui').createWallet(walletName, password, network || 'mainnet');
      else result = await require('./bitcoin').createWallet(walletName, password, network || 'mainnet');
      console.log(JSON.stringify({ walletName, chain, ...result }, null, 2));
      return;
    }
    if (action === 'list') {
      const password = await ask('Wallet-store password: ', true);
      console.log(JSON.stringify(walletStore.listWallets(password), null, 2));
      return;
    }
    if (action === 'address') {
      const [walletName, network] = args;
      if (!walletName) return usage();
      const password = await ask('Wallet-store password: ', true);
      console.log(JSON.stringify(await manager.getAddress(walletName, password, { network }), null, 2));
      return;
    }
    if (['import-evm', 'import-solana', 'import-sui', 'import-bitcoin'].includes(action)) {
      const [walletName, network = 'mainnet'] = args;
      if (!walletName) return usage();
      const password = await ask('Wallet-store password: ', true);
      const prompt = action === 'import-bitcoin' ? 'Bitcoin BIP39 recovery phrase: ' : action === 'import-sui' ? 'Sui private key (suiprivkey): ' : action === 'import-solana' ? 'Solana secret key (base58 or JSON byte array): ' : 'EVM private key: ';
      const secret = await ask(prompt, true);
      if (await ask('Type approve or decline: ') !== 'approve') throw new Error('User declined wallet import');
      let result;
      if (action === 'import-evm') result = manager.importEvmPrivateKey(walletName, secret, password);
      else if (action === 'import-solana') result = manager.importSolanaSecretKey(walletName, secret, password);
      else if (action === 'import-sui') result = await manager.importSuiSecretKey(walletName, secret, password, network);
      else result = await manager.importBitcoinMnemonic(walletName, secret, password, network);
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    if (action === 'remove') {
      const [walletName] = args;
      if (!walletName) return usage();
      const password = await ask('Wallet-store password: ', true);
      if (await ask('Type approve or decline: ') !== 'approve') throw new Error('User declined wallet deletion');
      console.log(JSON.stringify(manager.remove(walletName, password), null, 2));
      return;
    }
  }

  if (family === 'sui') {
    const sui = require('./sui');
    if (action === 'create') {
      const [walletName, network = 'mainnet'] = args;
      if (!walletName) return usage();
      const password = await ask('Wallet-store password: ', true);
      if (password !== await ask('Repeat password: ', true)) throw new Error('Wallet passwords must match');
      if (await ask('Type approve or decline: ') !== 'approve') throw new Error('User declined wallet creation');
      console.log(JSON.stringify(await sui.createWallet(walletName, password, network), null, 2));
      return;
    }
    const [walletName, network = 'mainnet', ...rest] = args;
    if (!walletName) return usage();
    const password = await ask('Wallet-store password: ', true);
    if (action === 'balance') console.log(JSON.stringify(await sui.getBalance(walletName, password, network), null, 2));
    else if (action === 'objects') console.log(JSON.stringify(await sui.getObjects(walletName, password, network), null, 2));
    else if (action === 'send') {
      const [to, amount] = rest;
      if (!to || !amount) return usage();
      console.log(JSON.stringify(await sui.transfer(walletName, password, to, amount, network), null, 2));
    } else return usage();
    return;
  }

  if (family === 'bitcoin') {
    const btc = require('./bitcoin');
    if (action === 'create') {
      const [walletName, network = 'mainnet'] = args;
      if (!walletName) return usage();
      const password = await ask('Wallet-store password: ', true);
      if (password !== await ask('Repeat password: ', true)) throw new Error('Wallet passwords must match');
      if (await ask('Type approve or decline: ') !== 'approve') throw new Error('User declined wallet creation');
      console.log(JSON.stringify(await btc.createWallet(walletName, password, network), null, 2));
      return;
    }
    const [walletName, network = 'mainnet', ...rest] = args;
    if (!walletName) return usage();
    const password = await ask('Wallet-store password: ', true);
    if (action === 'balance') console.log(JSON.stringify(await btc.getBalance(walletName, password, network), null, 2));
    else if (action === 'utxos') console.log(JSON.stringify(await btc.getUtxos(walletName, password, network), null, 2));
    else if (action === 'history') console.log(JSON.stringify(await btc.getHistory(walletName, password, network), null, 2));
    else if (action === 'send') {
      const [to, amount] = rest;
      if (!to || !amount) return usage();
      console.log(JSON.stringify(await btc.transfer(walletName, password, to, amount, network), null, 2));
    } else return usage();
    return;
  }

  if (family === 'portfolio' && action === 'wallet') {
    const [walletName, network] = args;
    if (!walletName) return usage();
    const password = await ask('Wallet-store password: ', true);
    console.log(JSON.stringify(await require('./portfolio').getWalletPortfolio(walletName, password, network ? { network } : {}), null, 2));
    return;
  }

  if (family === 'lifi' && action === 'status') {
    const [hash, fromNetwork, toNetwork] = args;
    if (!hash || !fromNetwork) return usage();
    console.log(JSON.stringify(await require('./lifi').getStatus(hash, fromNetwork, toNetwork), null, 2));
    return;
  }

  if (family === 'security' && action === 'revoke') {
    const [walletName, network, token, spender] = args;
    if (!walletName || !network || !token || !spender) return usage();
    const password = await ask('Wallet-store password: ', true);
    console.log(JSON.stringify(await require('./security').revokeApproval(walletName, password, network, token, spender), null, 2));
    return;
  }

  if (family === 'security' && action === 'token') {
    const [network, tokenAddress] = args;
    if (!network || !tokenAddress) return usage();
    console.log(JSON.stringify(await require('./security').scanToken(network, tokenAddress), null, 2));
    return;
  }

  if (family === 'audit' && action === 'list') {
    const [walletName, network, type] = args;
    console.log(JSON.stringify(require('./audit-log').list({ walletName, network, type }), null, 2));
    return;
  }

  if (family === 'policy' && action === 'show') {
    console.log(JSON.stringify(require('./wallet-policy').get(), null, 2));
    return;
  }

  usage();
  process.exitCode = 2;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.shortMessage || error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
