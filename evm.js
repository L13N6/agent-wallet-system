'use strict';

const { ethers } = require('ethers');
const { loadWallet } = require('./wallet-store');
const { parseUnitsExact } = require('./lib/amounts');
const { assertTransferAllowed, claimSpendReservationForBroadcast, recordAudit } = require('./guardrails');

const NETWORKS = Object.freeze({
  ethereum: { chainId: 1n, symbol: 'ETH', rpcEnv: 'ETHEREUM_RPC_URL', rpc: 'https://eth.llamarpc.com', explorer: 'https://etherscan.io' },
  'ethereum-sepolia': { chainId: 11155111n, symbol: 'ETH', rpcEnv: 'ETHEREUM_SEPOLIA_RPC_URL', rpc: 'https://ethereum-sepolia-rpc.publicnode.com', explorer: 'https://sepolia.etherscan.io' },
  avalanche: { chainId: 43114n, symbol: 'AVAX', rpcEnv: 'AVALANCHE_RPC_URL', rpc: 'https://api.avax.network/ext/bc/C/rpc', explorer: 'https://explorer.avax.network/c-chain' },
  'avalanche-fuji': { chainId: 43113n, symbol: 'AVAX', rpcEnv: 'AVALANCHE_FUJI_RPC_URL', rpc: 'https://api.avax-test.network/ext/bc/C/rpc', explorer: 'https://explorer-test.avax.network/c-chain' },
  xlayer: { chainId: 196n, symbol: 'OKB', rpcEnv: 'XLAYER_RPC_URL', rpc: 'https://rpc.xlayer.tech', explorer: 'https://www.okx.com/web3/explorer/xlayer' },
  'xlayer-testnet': { chainId: 1952n, symbol: 'OKB', rpcEnv: 'XLAYER_TESTNET_RPC_URL', rpc: 'https://testrpc.xlayer.tech/terigon', explorer: 'https://www.okx.com/web3/explorer/xlayer-test' },
  bsc: { chainId: 56n, symbol: 'BNB', rpcEnv: 'BSC_RPC_URL', rpc: 'https://bsc-dataseed.binance.org', explorer: 'https://bscscan.com' },
  polygon: { chainId: 137n, symbol: 'POL', rpcEnv: 'POLYGON_RPC_URL', rpc: 'https://polygon-rpc.com', explorer: 'https://polygonscan.com' },
  base: { chainId: 8453n, symbol: 'ETH', rpcEnv: 'BASE_RPC_URL', rpc: 'https://mainnet.base.org', explorer: 'https://basescan.org' },
  arbitrum: { chainId: 42161n, symbol: 'ETH', rpcEnv: 'ARBITRUM_RPC_URL', rpc: 'https://arb1.arbitrum.io/rpc', explorer: 'https://arbiscan.io' },
  optimism: { chainId: 10n, symbol: 'ETH', rpcEnv: 'OPTIMISM_RPC_URL', rpc: 'https://mainnet.optimism.io', explorer: 'https://optimistic.etherscan.io' },
  robinhood: { chainId: 4663n, symbol: 'ETH', rpcEnv: 'ROBINHOOD_RPC_URL', rpc: 'https://rpc.mainnet.chain.robinhood.com', explorer: 'https://robinhoodchain.blockscout.com' },
  'robinhood-testnet': { chainId: 46630n, symbol: 'ETH', rpcEnv: 'ROBINHOOD_TESTNET_RPC_URL', rpc: 'https://rpc.testnet.chain.robinhood.com', explorer: 'https://explorer.testnet.chain.robinhood.com' },
  ink: { chainId: 57073n, symbol: 'ETH', rpcEnv: 'INK_RPC_URL', rpc: 'https://rpc-gel.inkonchain.com', explorer: 'https://explorer.inkonchain.com' },
  'ink-sepolia': { chainId: 763373n, symbol: 'ETH', rpcEnv: 'INK_SEPOLIA_RPC_URL', rpc: 'https://rpc-gel-sepolia.inkonchain.com', explorer: 'https://explorer-sepolia.inkonchain.com' }
});

const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function transfer(address,uint256) returns (bool)'
];

function getNetworkConfig(network) {
  const config = NETWORKS[String(network || '').toLowerCase()];
  if (!config) throw new Error("Unsupported EVM network '" + network + "'");
  return config;
}

function getProvider(network, rpcUrl) {
  const config = getNetworkConfig(network);
  return new ethers.JsonRpcProvider(rpcUrl || process.env[config.rpcEnv] || config.rpc);
}

async function assertNetwork(provider, network) {
  const expected = getNetworkConfig(network).chainId;
  const actual = (await provider.getNetwork()).chainId;
  if (actual !== expected) throw new Error('RPC chain mismatch: expected ' + expected + ', received ' + actual);
  return actual;
}

function getSigner(walletName, password, provider) {
  const data = loadWallet(walletName, password);
  if (data.chain && data.chain !== 'evm') throw new Error("Wallet '" + walletName + "' is not an EVM wallet");
  return new ethers.Wallet(data.privateKey, provider);
}

async function getBalance(walletName, password, network = 'base') {
  const provider = getProvider(network);
  await assertNetwork(provider, network);
  const wallet = getSigner(walletName, password, provider);
  const balance = await provider.getBalance(wallet.address);
  const config = getNetworkConfig(network);
  return { address: wallet.address, network, chainId: config.chainId.toString(), balance: ethers.formatEther(balance), symbol: config.symbol };
}

async function buildContractTx(walletAddress, network, contractAddress, abi, method, params = []) {
  if (!ethers.isAddress(walletAddress) || !ethers.isAddress(contractAddress)) throw new Error('Invalid wallet or contract address');
  const provider = getProvider(network);
  const chainId = await assertNetwork(provider, network);
  const contract = new ethers.Contract(contractAddress, abi, provider);
  if (typeof contract[method] !== 'function') throw new Error('Contract method not found: ' + method);
  const txRequest = await contract[method].populateTransaction(...params, { from: walletAddress });
  const request = { ...txRequest, from: ethers.getAddress(walletAddress) };
  await provider.call(request);
  const gasLimit = await provider.estimateGas(request);
  return {
    to: request.to,
    data: request.data,
    value: request.value ? request.value.toString() : '0',
    chainId: chainId.toString(),
    gasLimit: gasLimit.toString()
  };
}

async function callContractReadOnly(network, contractAddress, abi, method, params = []) {
  if (!ethers.isAddress(contractAddress)) throw new Error('Invalid contract address');
  const provider = getProvider(network);
  await assertNetwork(provider, network);
  const contract = new ethers.Contract(contractAddress, abi, provider);
  if (typeof contract[method] !== 'function') throw new Error('Contract method not found: ' + method);
  return contract[method](...params);
}

async function confirm(options, phrase, prompt, details = {}) {
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase, prompt, details }) !== true) throw new Error('Transaction cancelled');
    return;
  }
  const { ask } = require('./wallet-store');
  if (await ask(prompt + ' Type "' + phrase + '" to continue: ') !== phrase) throw new Error('Transaction cancelled');
}

async function transferNative(walletName, password, toAddress, amount, network = 'base', options = {}) {
  if (!ethers.isAddress(toAddress)) throw new Error('Invalid recipient address');
  const config = getNetworkConfig(network);
  const provider = getProvider(network, options.rpcUrl);
  await assertNetwork(provider, network);
  const wallet = getSigner(walletName, password, provider);
  const value = parseUnitsExact(amount, 18);
  const request = { to: ethers.getAddress(toAddress), value };
  const gasEstimate = await provider.estimateGas({ ...request, from: wallet.address });
  const gasLimit = gasEstimate * 120n / 100n;
  const feeData = await provider.getFeeData();
  const feePerGas = feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) throw new Error('RPC did not return a usable gas price');
  const estimatedFee = gasLimit * feePerGas;
  if (await provider.getBalance(wallet.address) < value + estimatedFee) {
    throw new Error('Insufficient native balance for amount and gas');
  }

  console.log('Network: ' + network + ' (chainId ' + config.chainId + ')');
  console.log('From: ' + wallet.address);
  const policyResult = await assertTransferAllowed({ walletName, network, asset: config.symbol, amount: String(amount), to: request.to, operation: 'transfer' });
  console.log('To: ' + request.to);
  console.log('Amount: ' + amount + ' ' + config.symbol);
  console.log('Estimated gas: ' + ethers.formatEther(estimatedFee) + ' ' + config.symbol);
  await confirm(options, 'SEND', 'Review the transfer details', {
    network, chainId: config.chainId.toString(), from: wallet.address, to: request.to,
    asset: config.symbol, amount, estimatedFee: ethers.formatEther(estimatedFee), gasLimit: gasLimit.toString()
  });
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network, asset: config.symbol });
  const tx = await wallet.sendTransaction({ ...request, gasLimit });
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error('Native transfer failed on-chain');
  recordAudit({ type: 'transfer.broadcast', walletName, network, asset: config.symbol, amount: String(amount), to: request.to, txHash: tx.hash, reservationId: policyResult.reservationId, status: 'success' });
  return { hash: tx.hash, blockNumber: receipt.blockNumber, status: receipt.status };
}

async function transferToken(walletName, password, tokenAddress, toAddress, amount, network = 'base', options = {}) {
  if (!ethers.isAddress(tokenAddress) || !ethers.isAddress(toAddress)) throw new Error('Invalid token or recipient address');
  const config = getNetworkConfig(network);
  const provider = getProvider(network, options.rpcUrl);
  await assertNetwork(provider, network);
  const wallet = getSigner(walletName, password, provider);
  if (await provider.getCode(tokenAddress) === '0x') throw new Error('Token address has no contract code on the selected chain');

  const token = new ethers.Contract(tokenAddress, ERC20_ABI, wallet);
  const [decimals, symbol, balance] = await Promise.all([
    token.decimals(),
    token.symbol().catch(() => 'TOKEN'),
    token.balanceOf(wallet.address)
  ]);
  if (!Number.isInteger(Number(decimals)) || Number(decimals) > 36) throw new Error('Unsupported token decimals');
  const value = parseUnitsExact(amount, Number(decimals));
  if (balance < value) throw new Error('Insufficient token balance');
  const recipient = ethers.getAddress(toAddress);

  const callResult = await token.transfer.staticCall(recipient, value);
  if (callResult === false) throw new Error('Token contract rejected the transfer during preflight');
  const gasEstimate = await token.transfer.estimateGas(recipient, value);
  const gasLimit = gasEstimate * 120n / 100n;
  const feeData = await provider.getFeeData();
  const feePerGas = feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) throw new Error('RPC did not return a usable gas price');
  const estimatedFee = gasLimit * feePerGas;
  if (await provider.getBalance(wallet.address) < estimatedFee) throw new Error('Insufficient native balance for gas');

  console.log('Network: ' + network + ' (chainId ' + config.chainId + ')');
  console.log('From: ' + wallet.address);
  const policyResult = await assertTransferAllowed({ walletName, network, asset: symbol, amount: String(amount), to: recipient, operation: 'transfer' });
  console.log('Token: ' + ethers.getAddress(tokenAddress) + ' (' + symbol + ')');
  console.log('To: ' + recipient);
  console.log('Amount: ' + amount + ' ' + symbol);
  console.log('Estimated gas: ' + ethers.formatEther(estimatedFee) + ' ' + config.symbol);
  await confirm(options, 'SEND', 'Review the token transfer', {
    network, chainId: config.chainId.toString(), from: wallet.address, to: recipient,
    token: ethers.getAddress(tokenAddress), symbol, amount, estimatedFee: ethers.formatEther(estimatedFee), gasLimit: gasLimit.toString()
  });
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network, asset: symbol });
  const tx = await token.transfer(recipient, value, { gasLimit });
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error('Token transfer failed on-chain');
  recordAudit({ type: 'transfer.broadcast', walletName, network, asset: symbol, amount: String(amount), to: recipient, txHash: tx.hash, reservationId: policyResult.reservationId, status: 'success' });
  return { hash: tx.hash, blockNumber: receipt.blockNumber, status: receipt.status };
}

module.exports = { NETWORKS, getNetworkConfig, getProvider, assertNetwork, getBalance, buildContractTx, callContractReadOnly, transferNative, transferToken };
