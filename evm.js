'use strict';

const { ethers } = require('ethers');
const { loadWallet } = require('./wallet-store');
const { parseUnitsExact } = require('./lib/amounts');
const {
  assertTransferAllowed, claimSpendReservationForBroadcast, recordAudit,
  revalidateTransferPolicy, releaseSpendReservation
} = require('./guardrails');
const { digest } = require('./transaction-intents');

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



function assertIntentRequestKeys(request, expectedOperation) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('A transaction request object is required');
  const allowed = expectedOperation === 'evm.transferNative'
    ? ['operation', 'walletName', 'walletAddress', 'network', 'to', 'amount']
    : ['operation', 'walletName', 'walletAddress', 'network', 'tokenAddress', 'to', 'amount'];
  for (const key of Object.keys(request)) {
    if (!allowed.includes(key)) throw new Error('Unsupported transaction request field: ' + key);
  }
  if (request.operation !== expectedOperation) throw new Error('Unsupported EVM intent operation');
  if (typeof request.walletName !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(request.walletName)) throw new Error('Invalid policy profile name');
  if (request.walletAddress !== undefined && !ethers.isAddress(request.walletAddress)) throw new Error('Invalid external owner wallet address');
  if (typeof request.network !== 'string' || !request.network) throw new Error('An explicit EVM network is required');
  if (typeof request.amount !== 'string' || request.amount.length > 100) throw new Error('Amount must be a decimal string');
  if (!ethers.isAddress(request.to)) throw new Error('Invalid recipient address');
  if (expectedOperation === 'evm.transferToken' && !ethers.isAddress(request.tokenAddress)) throw new Error('Invalid token address');
}

function feeOverridesFromData(feeData) {
  if (feeData.maxFeePerGas && feeData.maxPriorityFeePerGas) {
    return {
      feeType: 'eip1559',
      maxFeePerGas: feeData.maxFeePerGas.toString(),
      maxPriorityFeePerGas: feeData.maxPriorityFeePerGas.toString(),
      feeCapPerGas: feeData.maxFeePerGas
    };
  }
  if (feeData.gasPrice) {
    return { feeType: 'legacy', gasPrice: feeData.gasPrice.toString(), feeCapPerGas: feeData.gasPrice };
  }
  throw new Error('RPC did not return usable fee data');
}

function toTransactionFeeOverrides(payload) {
  if (payload.feeType === 'eip1559') {
    return { maxFeePerGas: BigInt(payload.maxFeePerGas), maxPriorityFeePerGas: BigInt(payload.maxPriorityFeePerGas) };
  }
  if (payload.feeType === 'legacy') return { gasPrice: BigInt(payload.gasPrice) };
  throw new Error('Unsupported prepared fee type');
}

async function prepareTransferIntent(request, password, options = {}) {
  if (!request || typeof request !== 'object') throw new Error('Transaction request is required');
  const operation = request.operation;
  if (!['evm.transferNative', 'evm.transferToken'].includes(operation)) throw new Error('Unsupported EVM intent operation');
  assertIntentRequestKeys(request, operation);
  const network = String(request.network).toLowerCase();
  const config = getNetworkConfig(network);
  const provider = options.provider || getProvider(network);
  await assertNetwork(provider, network);
  const wallet = options.wallet || (request.walletAddress
    ? new ethers.VoidSigner(ethers.getAddress(request.walletAddress), provider)
    : getSigner(request.walletName, password, provider));
  if (request.walletAddress && ethers.getAddress(wallet.address) !== ethers.getAddress(request.walletAddress)) {
    throw new Error('External signer address does not match the requested owner wallet');
  }
  const recipient = ethers.getAddress(request.to);
  const feeData = await provider.getFeeData();

  if (operation === 'evm.transferNative') {
    const value = parseUnitsExact(request.amount, 18);
    if (value <= 0n) throw new Error('Transfer amount must be greater than zero');
    const gasEstimate = await provider.estimateGas({ from: wallet.address, to: recipient, value });
    const gasLimit = gasEstimate * 120n / 100n;
    const fee = feeOverridesFromData(feeData);
    const estimatedFee = gasLimit * fee.feeCapPerGas;
    if (await provider.getBalance(wallet.address) < value + estimatedFee) throw new Error('Insufficient native balance for amount and maximum estimated gas');
    const policy = await assertTransferAllowed({
      walletName: request.walletName, network, asset: config.symbol,
      amount: request.amount, to: recipient, operation: 'transfer'
    }, { requirePolicy: true });
    if (policy.enforced !== true || !policy.policyHash) throw new Error('Cloud transaction policy was not enforced');
    const executionPayload = {
      version: 1, family: 'evm', kind: 'native-transfer',
      walletName: request.walletName, network, chainId: config.chainId.toString(),
      from: ethers.getAddress(wallet.address), to: recipient, amount: request.amount,
      asset: config.symbol, valueWei: value.toString(), gasLimit: gasLimit.toString(),
      ownerTransaction: { to: recipient, data: '0x', value: value.toString() },
      feeType: fee.feeType,
      ...(fee.maxFeePerGas ? { maxFeePerGas: fee.maxFeePerGas } : {}),
      ...(fee.maxPriorityFeePerGas ? { maxPriorityFeePerGas: fee.maxPriorityFeePerGas } : {}),
      ...(fee.gasPrice ? { gasPrice: fee.gasPrice } : {}),
      estimatedFeeWei: estimatedFee.toString(), reservationId: policy.reservationId || null,
      policyHash: policy.policyHash
    };
    return {
      policyEnforced: true, policyHash: policy.policyHash, executionPayload,
      summary: {
        operation, walletName: request.walletName, network, chainId: config.chainId.toString(), from: executionPayload.from,
        to: recipient, asset: config.symbol, amount: request.amount,
        estimatedMaximumFee: ethers.formatEther(estimatedFee) + ' ' + config.symbol,
        gasLimit: gasLimit.toString()
      }
    };
  }

  const tokenAddress = ethers.getAddress(request.tokenAddress);
  if (await provider.getCode(tokenAddress) === '0x') throw new Error('Token address has no contract code on selected chain');
  const token = options.tokenFactory ? options.tokenFactory(tokenAddress, ERC20_ABI, wallet) : new ethers.Contract(tokenAddress, ERC20_ABI, wallet);
  const [decimals, symbol, balance] = await Promise.all([
    token.decimals(), token.symbol().catch(() => 'TOKEN'), token.balanceOf(wallet.address)
  ]);
  const tokenDecimals = Number(decimals);
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) throw new Error('Cloud EVM token policies support token decimals from 0 to 18');
  const value = parseUnitsExact(request.amount, tokenDecimals);
  if (value <= 0n) throw new Error('Transfer amount must be greater than zero');
  if (balance < value) throw new Error('Insufficient token balance');
  const callResult = await token.transfer.staticCall(recipient, value);
  if (callResult === false) throw new Error('Token contract rejected the transfer during preflight');
  const gasEstimate = await token.transfer.estimateGas(recipient, value);
  const gasLimit = gasEstimate * 120n / 100n;
  const fee = feeOverridesFromData(feeData);
  const estimatedFee = gasLimit * fee.feeCapPerGas;
  if (await provider.getBalance(wallet.address) < estimatedFee) throw new Error('Insufficient native balance for maximum estimated gas');
  const policyAsset = tokenAddress.toLowerCase();
  const policy = await assertTransferAllowed({
    walletName: request.walletName, network, asset: policyAsset,
    amount: request.amount, to: recipient, operation: 'transfer'
  }, { requirePolicy: true });
  if (policy.enforced !== true || !policy.policyHash) throw new Error('Cloud transaction policy was not enforced');
  const executionPayload = {
    version: 1, family: 'evm', kind: 'token-transfer',
    walletName: request.walletName, network, chainId: config.chainId.toString(),
    from: ethers.getAddress(wallet.address), to: recipient, tokenAddress,
    tokenSymbol: String(symbol).slice(0, 64), tokenDecimals,
    amount: request.amount, asset: policyAsset, value: value.toString(),
    gasLimit: gasLimit.toString(),
    ownerTransaction: {
      to: tokenAddress,
      data: new ethers.Interface(ERC20_ABI).encodeFunctionData('transfer', [recipient, value]),
      value: '0'
    },
    feeType: fee.feeType,
    ...(fee.maxFeePerGas ? { maxFeePerGas: fee.maxFeePerGas } : {}),
    ...(fee.maxPriorityFeePerGas ? { maxPriorityFeePerGas: fee.maxPriorityFeePerGas } : {}),
    ...(fee.gasPrice ? { gasPrice: fee.gasPrice } : {}),
    estimatedFeeWei: estimatedFee.toString(), reservationId: policy.reservationId || null,
    policyHash: policy.policyHash
  };
  return {
    policyEnforced: true, policyHash: policy.policyHash, executionPayload,
    summary: {
      operation, walletName: request.walletName, network, chainId: config.chainId.toString(), from: executionPayload.from,
      to: recipient, asset: policyAsset, tokenAddress, tokenSymbol: executionPayload.tokenSymbol,
      amount: request.amount,
      estimatedMaximumFee: ethers.formatEther(estimatedFee) + ' ' + config.symbol,
      gasLimit: gasLimit.toString()
    }
  };
}

function toOwnerWalletTransaction(executionPayload) {
  if (!executionPayload || executionPayload.family !== 'evm' || executionPayload.version !== 1 ||
      !executionPayload.ownerTransaction || !ethers.isAddress(executionPayload.from) ||
      !ethers.isAddress(executionPayload.ownerTransaction.to) ||
      typeof executionPayload.ownerTransaction.data !== 'string' ||
      !/^0x(?:[0-9a-fA-F]{2})*$/.test(executionPayload.ownerTransaction.data)) {
    throw new Error('Invalid unsigned external-wallet transaction payload');
  }
  const transaction = {
    from: ethers.getAddress(executionPayload.from),
    to: ethers.getAddress(executionPayload.ownerTransaction.to),
    data: executionPayload.ownerTransaction.data,
    value: ethers.toQuantity(BigInt(executionPayload.ownerTransaction.value)),
    gas: ethers.toQuantity(BigInt(executionPayload.gasLimit))
  };
  if (executionPayload.feeType === 'eip1559') {
    transaction.maxFeePerGas = ethers.toQuantity(BigInt(executionPayload.maxFeePerGas));
    transaction.maxPriorityFeePerGas = ethers.toQuantity(BigInt(executionPayload.maxPriorityFeePerGas));
  } else if (executionPayload.feeType === 'legacy') {
    transaction.gasPrice = ethers.toQuantity(BigInt(executionPayload.gasPrice));
  } else {
    throw new Error('Unsupported external-wallet transaction fee type');
  }
  return transaction;
}

function revalidatePreparedTransfer(executionPayload, policyHash) {
  if (!executionPayload || executionPayload.family !== 'evm' || executionPayload.version !== 1) throw new Error('Invalid prepared EVM transaction payload');
  if (executionPayload.policyHash !== policyHash) throw new Error('Prepared transaction policy hash mismatch');
  return revalidateTransferPolicy({
    reservationId: executionPayload.reservationId,
    policyHash,
    details: {
      walletName: executionPayload.walletName, network: executionPayload.network,
      asset: executionPayload.asset, amount: executionPayload.amount, to: executionPayload.to
    }
  });
}

async function releasePreparedTransfer(executionPayload) {
  if (!executionPayload || executionPayload.family !== 'evm') return { released: false, reason: 'invalid-payload' };
  return releaseSpendReservation(executionPayload.reservationId, {
    walletName: executionPayload.walletName, network: executionPayload.network,
    asset: executionPayload.asset, amount: executionPayload.amount, to: executionPayload.to
  });
}

async function executePreparedTransferInternal(executionPayload, password, payloadHash, options = {}) {
  if (!executionPayload || executionPayload.family !== 'evm' || executionPayload.version !== 1) throw new Error('Invalid prepared EVM transaction payload');
  if (digest(executionPayload) !== payloadHash) throw new Error('Prepared EVM transaction payload hash mismatch');
  const network = String(executionPayload.network || '').toLowerCase();
  const config = getNetworkConfig(network);
  if (String(executionPayload.chainId) !== config.chainId.toString()) throw new Error('Prepared EVM chain ID does not match network');
  const provider = options.provider || getProvider(network);
  await assertNetwork(provider, network);
  const wallet = options.wallet || getSigner(executionPayload.walletName, password, provider);
  if (ethers.getAddress(wallet.address) !== ethers.getAddress(executionPayload.from)) throw new Error('Prepared EVM sender does not match wallet address');
  await revalidatePreparedTransfer(executionPayload, executionPayload.policyHash);

  const gasLimit = BigInt(executionPayload.gasLimit);
  const feeOverrides = toTransactionFeeOverrides(executionPayload);
  const feePerGas = executionPayload.feeType === 'eip1559' ? BigInt(executionPayload.maxFeePerGas) : BigInt(executionPayload.gasPrice);
  const estimatedFee = gasLimit * feePerGas;
  const txOverrides = { gasLimit, ...feeOverrides, chainId: config.chainId };

  if (executionPayload.kind === 'native-transfer') {
    const value = BigInt(executionPayload.valueWei);
    if (await provider.getBalance(wallet.address) < value + estimatedFee) throw new Error('Insufficient native balance at execution time');
    revalidatePreparedTransfer(executionPayload, executionPayload.policyHash);
    claimSpendReservationForBroadcast(executionPayload.reservationId, {
      walletName: executionPayload.walletName, network, asset: executionPayload.asset,
      amount: executionPayload.amount, to: executionPayload.to
    });
    let broadcastAttempted = false;
    try {
      broadcastAttempted = true;
      options.onBroadcastAttempt?.();
      const transaction = await wallet.sendTransaction({ to: executionPayload.to, value, ...txOverrides });
      const result = { status: 'submitted', txHash: transaction.hash, network, chainId: config.chainId.toString() };
      try {
        recordAudit({ type: 'transfer.broadcast', walletName: executionPayload.walletName, network,
          asset: executionPayload.asset, amount: executionPayload.amount, to: executionPayload.to,
          txHash: transaction.hash, reservationId: executionPayload.reservationId || undefined, status: 'success' });
      } catch (auditError) {
        result.auditWarning = 'Broadcast succeeded, but the audit log write failed: ' + auditError.message;
      }
      return result;
    } catch (error) {
      if (broadcastAttempted) error.broadcastAttempted = true;
      throw error;
    }
  }

  if (executionPayload.kind === 'token-transfer') {
    const tokenAddress = ethers.getAddress(executionPayload.tokenAddress);
    if (await provider.getCode(tokenAddress) === '0x') throw new Error('Prepared token contract has no code on selected chain');
    const token = options.tokenFactory ? options.tokenFactory(tokenAddress, ERC20_ABI, wallet) : new ethers.Contract(tokenAddress, ERC20_ABI, wallet);
    const [decimals, balance, nativeBalance] = await Promise.all([
      token.decimals(), token.balanceOf(wallet.address), provider.getBalance(wallet.address)
    ]);
    if (Number(decimals) !== executionPayload.tokenDecimals) throw new Error('Token decimals changed since transaction preparation');
    const value = BigInt(executionPayload.value);
    if (balance < value) throw new Error('Insufficient token balance at execution time');
    if (nativeBalance < estimatedFee) throw new Error('Insufficient native balance for gas at execution time');
    const recipient = ethers.getAddress(executionPayload.to);
    const simulation = await token.transfer.staticCall(recipient, value);
    if (simulation === false) throw new Error('Token contract rejected transfer during execution preflight');
    const currentEstimate = await token.transfer.estimateGas(recipient, value);
    if (currentEstimate > gasLimit) throw new Error('Token gas estimate exceeds the approved gas limit; request a new approval');
    revalidatePreparedTransfer(executionPayload, executionPayload.policyHash);
    claimSpendReservationForBroadcast(executionPayload.reservationId, {
      walletName: executionPayload.walletName, network, asset: executionPayload.asset,
      amount: executionPayload.amount, to: executionPayload.to
    });
    let broadcastAttempted = false;
    try {
      broadcastAttempted = true;
      options.onBroadcastAttempt?.();
      const transaction = await token.transfer(recipient, value, txOverrides);
      const result = { status: 'submitted', txHash: transaction.hash, network, chainId: config.chainId.toString(), tokenAddress };
      try {
        recordAudit({ type: 'transfer.broadcast', walletName: executionPayload.walletName, network,
          asset: executionPayload.asset, amount: executionPayload.amount, to: executionPayload.to,
          txHash: transaction.hash, reservationId: executionPayload.reservationId || undefined, status: 'success' });
      } catch (auditError) {
        result.auditWarning = 'Broadcast succeeded, but the audit log write failed: ' + auditError.message;
      }
      return result;
    } catch (error) {
      if (broadcastAttempted) error.broadcastAttempted = true;
      throw error;
    }
  }

  throw new Error('Unsupported prepared EVM transaction kind');
}

async function executePreparedTransfer(executionPayload, password, payloadHash, options = {}) {
  let broadcastAttempted = false;
  const wrappedOptions = {
    ...options,
    onBroadcastAttempt: () => { broadcastAttempted = true; }
  };
  try {
    return await executePreparedTransferInternal(executionPayload, password, payloadHash, wrappedOptions);
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    failure.broadcastAttempted = broadcastAttempted;
    throw failure;
  }
}

module.exports = { NETWORKS, getNetworkConfig, getProvider, assertNetwork, getBalance, buildContractTx, callContractReadOnly, transferNative, transferToken, prepareTransferIntent, toOwnerWalletTransaction, revalidatePreparedTransfer, releasePreparedTransfer, executePreparedTransfer };
