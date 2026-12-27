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
