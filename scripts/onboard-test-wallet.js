'use strict';

const { ask } = require('../wallet-store');
const { generateWallet } = require('../generate');
const { getAddress } = require('../wallet-manager');
const { getWalletPortfolio } = require('../portfolio');
const { getNetworkConfig } = require('../evm');

async function main() {
  const walletName = process.argv[2] || 'test-evm';
  const network = process.argv[3] || 'ethereum-sepolia';
  const networkConfig = getNetworkConfig(network);

  const password = await ask('Wallet-store master password (hidden): ', true);
  if (password.length < 12) throw new Error('Password must contain at least 12 characters');
  if (password !== await ask('Repeat wallet-store master password (hidden): ', true)) {
    throw new Error('Passwords do not match');
  }

  const created = generateWallet(walletName, password);
  const walletAddress = await getAddress(walletName, password);
  if (created.address.toLowerCase() !== walletAddress.address.toLowerCase()) {
    throw new Error('Generated wallet address does not match the encrypted wallet-store record');
  }

  const portfolio = await getWalletPortfolio(walletName, password, { network });
  const report = portfolio.reports.find((item) => item.network === network);
  if (!report) throw new Error('Portfolio did not return the requested EVM network');
  if (report.address.toLowerCase() !== walletAddress.address.toLowerCase()) {
    throw new Error('Portfolio address does not match the generated wallet address');
  }

  console.log('\n=== TEST EVM WALLET CREATED ===');
  console.log(JSON.stringify({
    walletName,
    chain: 'evm',
    network,
    chainId: networkConfig.chainId.toString(),
    address: walletAddress.address,
    portfolio: {
      address: report.address,
      network: report.network,
      chainId: report.chainId,
      assets: report.assets.map((asset) => ({
        type: asset.type,
        symbol: asset.symbol,
        balance: asset.balance,
        decimals: asset.decimals
      }))
    }
  }, null, 2));
  console.log('\nTest wallet created and address/portfolio verified.');
  console.log('This wallet is for testing only. Do not fund it with mainnet assets.');
  console.log('The recovery phrase remains encrypted in the wallet store and is not printed.');
  console.log('Back up recovery material offline from a trusted local terminal before using the wallet.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.shortMessage || error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
