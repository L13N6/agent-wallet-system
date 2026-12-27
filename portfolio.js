'use strict';

const { ethers } = require('ethers');
const { PublicKey } = require('@solana/web3.js');
const { loadWallet } = require('./wallet-store');
const evm = require('./evm');
const sui = require('./sui');
const bitcoin = require('./bitcoin');
const solana = require('./solana');

const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)'
];

async function getEvmPortfolio(address, network = 'ethereum', tokenAddresses = [], options = {}) {
  if (!ethers.isAddress(address)) throw new Error('Invalid EVM portfolio address');
  const provider = evm.getProvider(network, options.rpcUrl);
  await evm.assertNetwork(provider, network);
  const config = evm.getNetworkConfig(network);
  const nativeBalance = await provider.getBalance(address);
  const assets = [{ network, chainId: config.chainId.toString(), address: null, symbol: config.symbol, decimals: 18, balance: ethers.formatEther(nativeBalance), rawBalance: nativeBalance.toString(), type: 'native' }];
  for (const tokenAddress of tokenAddresses) {
    if (!ethers.isAddress(tokenAddress)) throw new Error(`Invalid token address '${tokenAddress}'`);
    const token = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
    const [rawBalance, decimals, symbol] = await Promise.all([token.balanceOf(address), token.decimals(), token.symbol().catch(() => 'TOKEN')]);
    if (!Number.isInteger(Number(decimals)) || Number(decimals) > 36) throw new Error(`Unsupported decimals for ${tokenAddress}`);
    assets.push({ network, chainId: config.chainId.toString(), address: ethers.getAddress(tokenAddress), symbol, decimals: Number(decimals), balance: ethers.formatUnits(rawBalance, Number(decimals)), rawBalance: rawBalance.toString(), type: 'erc20' });
  }
  return { address: ethers.getAddress(address), network, assets };
}

function selectEvmPortfolioNetworks(options = {}) {
  if (Array.isArray(options.networks)) return [...options.networks];
  if (typeof options.network === 'string' && options.network.length > 0) return [options.network];
  return ['ethereum', 'base', 'arbitrum', 'optimism', 'bsc', 'polygon', 'avalanche', 'xlayer'];
}

async function getWalletPortfolio(walletName, password, options = {}) {
  const wallet = loadWallet(walletName, password);
  if (wallet.chain === 'evm') {
    const address = new ethers.Wallet(wallet.privateKey).address;
    const networks = selectEvmPortfolioNetworks(options);
    const reports = await Promise.all(networks.map((network) => getEvmPortfolio(address, network, (options.tokens && options.tokens[network]) || [], options)));
    return { walletName, chain: 'evm', address, reports };
  }
  if (wallet.chain === 'solana') {
    const network = options.network || 'mainnet';
    return { walletName, chain: 'solana', report: await solana.getBalance(walletName, password, network) };
  }
  if (wallet.chain === 'sui') {
    const network = options.network || wallet.network || 'mainnet';
    return { walletName, chain: 'sui', report: await sui.getBalance(walletName, password, network, options) };
  }
  if (wallet.chain === 'bitcoin') {
    const network = options.network || wallet.network || 'mainnet';
    return { walletName, chain: 'bitcoin', report: await bitcoin.getBalance(walletName, password, network, options) };
  }
  throw new Error(`Portfolio support is not available for wallet chain '${wallet.chain}'`);
}

async function getPublicPortfolio(request) {
  const results = [];
  for (const item of request.evm || []) results.push(await getEvmPortfolio(item.address, item.network, item.tokens || [], item));
  for (const item of request.solana || []) {
    let owner;
    try { owner = new PublicKey(item.address); } catch { throw new Error('Invalid public Solana address'); }
    const network = item.network || 'mainnet';
    const connection = solana.getConnection(network, item.rpcUrl);
    const lamports = BigInt(await connection.getBalance(owner, 'confirmed'));
    const whole = lamports / 1000000000n;
    const fractional = (lamports % 1000000000n).toString().padStart(9, '0').replace(/0+$/, '');
    results.push({ address: owner.toBase58(), network, assets: [{ symbol: 'SOL', type: 'native', decimals: 9, rawBalance: lamports.toString(), balance: fractional ? `${whole}.${fractional}` : whole.toString() }] });
  }
  for (const item of request.sui || []) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(item.address || '')) throw new Error('Invalid public Sui address');
    const client = await sui.getClient(item.network || 'mainnet', item.rpcUrl);
    const { balance } = await client.getBalance({ owner: item.address });
    results.push({ address: item.address, network: item.network || 'mainnet', assets: [{ symbol: 'SUI', type: 'native', decimals: 9, rawBalance: balance.balance, balance: sui.formatUnits(balance.balance, 9) }] });
  }
  for (const item of request.bitcoin || []) {
    if (typeof item.address !== 'string' || !/^(bc1|tb1|[13mn2])[a-zA-HJ-NP-Z0-9]{20,90}$/.test(item.address)) throw new Error('Invalid Bitcoin public address');
    const network = bitcoin.getNetworkConfig(item.network || 'mainnet');
    const provider = await bitcoin.getProvider(network.network, item.fetch || globalThis.fetch);
    const balance = await provider.balance(item.address);
    const sats = BigInt(balance.confirmed || 0) + BigInt(balance.unconfirmed || 0);
    results.push({ address: item.address, network: network.network, assets: [{ symbol: 'BTC', type: 'native', decimals: 8, rawBalance: sats.toString(), balance: `${sats / 100000000n}.${(sats % 100000000n).toString().padStart(8, '0')}` }] });
  }
  return { results };
}

module.exports = { getEvmPortfolio, getWalletPortfolio, getPublicPortfolio, selectEvmPortfolioNetworks };
