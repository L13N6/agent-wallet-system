'use strict';

const { ethers } = require('ethers');
const { loadWallet, ask } = require('./wallet-store');
const { parseUnitsExact } = require('./lib/amounts');
const { getProvider, getNetworkConfig, assertNetwork } = require('./evm');
const { assertTransferAllowed, claimSpendReservationForBroadcast, assertRecipientAllowed, recordAudit } = require('./guardrails');

const API_BASE = 'https://li.quest/v1';
const NATIVE_TOKEN = '0x0000000000000000000000000000000000000000';
// Uniswap Permit2 contract used by LI.FI's Permit2Proxy flows (not LI.FI Permit2Proxy itself).
const UNISWAP_PERMIT2_SPENDER = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const NATIVE_TOKEN_ALIASES = new Set([
  NATIVE_TOKEN,
  '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
]);

function sameTokenAddress(left, right) {
  const a = String(left || '').toLowerCase();
  const b = String(right || '').toLowerCase();
  return NATIVE_TOKEN_ALIASES.has(a) && NATIVE_TOKEN_ALIASES.has(b) ? true : a === b;
}

function shouldRefreshAllowance(currentAllowance) { return BigInt(currentAllowance) > 0n; }

function validateNativeValue(inputToken, fromAmount, transactionValue) {
  const token = String(inputToken || '').toLowerCase();
  const amount = BigInt(fromAmount);
  const value = BigInt(transactionValue === undefined || transactionValue === null ? 0 : transactionValue);
  if (amount <= 0n) throw new Error('LI.FI input amount must be positive');
  if (value < 0n) throw new Error('LI.FI transaction value cannot be negative');
  const nativeInput = NATIVE_TOKEN_ALIASES.has(token);
  if (nativeInput && value !== amount) {
    throw new Error('LI.FI native transaction value does not match the requested native input amount');
  }
  if (!nativeInput && value !== 0n) {
    throw new Error('LI.FI ERC-20 route unexpectedly includes native transaction value');
  }
  return value;
}
const ERC20_ABI = [
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)'
];

// LI.FI Diamond and Permit2Proxy addresses from LI.FI's published deployments/*.json.
// Unknown networks fail closed until their deployment is reviewed and added here.
const LIFI_DEPLOYMENTS = Object.freeze({
  ethereum: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  'ethereum-sepolia': { diamond: '0xeCeC3970Ca674278DA8D9B1c484ACaF6B20181F5' },
  bsc: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  polygon: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  base: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  arbitrum: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  optimism: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  avalanche: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  xlayer: { diamond: '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE' },
  ink: { diamond: '0x864b314D4C5a0399368609581d3E8933a63b9232' },
  robinhood: { diamond: '0xB477751B76CF82d00a686A1232f5fCD772414Af3' }
});

function getLifiDeployment(network) {
  const deployment = LIFI_DEPLOYMENTS[String(network || '').toLowerCase()];
  if (!deployment) throw new Error('LI.FI execution is not enabled: no reviewed contract deployment for ' + network);
  return deployment;
}

function assertTrustedLifiTarget(network, target) {
  const deployment = getLifiDeployment(network);
  if (!ethers.isAddress(target) || ethers.getAddress(target) !== ethers.getAddress(deployment.diamond)) {
    throw new Error('LI.FI transaction target is not the trusted Diamond deployment for ' + network);
  }
  return true;
}

function assertTrustedApprovalSpender(network, spender) {
  const deployment = getLifiDeployment(network);
  if (!ethers.isAddress(spender)) throw new Error('LI.FI returned an invalid token approval spender');
  const candidate = ethers.getAddress(spender).toLowerCase();
  const trusted = [deployment.diamond, UNISWAP_PERMIT2_SPENDER].map((address) => ethers.getAddress(address).toLowerCase());
  if (!trusted.includes(candidate)) {
    throw new Error('LI.FI approval spender is not a trusted spender deployment for ' + network);
  }
  return true;
}

async function apiRequest(path, params = {}, options = {}) {
  const url = new URL(`${API_BASE}${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  const headers = { accept: 'application/json' };
  if (process.env.LIFI_API_KEY) headers['x-lifi-api-key'] = process.env.LIFI_API_KEY;
  const fetcher = options.fetch || globalThis.fetch;
  if (typeof fetcher !== 'function') throw new Error('Fetch-compatible transport is required');
  const response = await fetcher(url, { method: 'GET', headers, signal: options.signal });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { throw new Error('LI.FI returned a malformed response'); }
  if (!response.ok) throw new Error(`LI.FI API error (${response.status}): ${body.message || body.error || 'request failed'}`);
  return body;
}

function walletSigner(walletName, password, provider) {
  const wallet = loadWallet(walletName, password);
  if (wallet.chain !== 'evm') throw new Error(`Wallet '${walletName}' is not an EVM wallet`);
  return new ethers.Wallet(wallet.privateKey, provider);
}

async function tokenInfo(network, tokenAddress, provider) {
  if (tokenAddress.toLowerCase() === NATIVE_TOKEN || tokenAddress.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee') {
    return { decimals: 18, symbol: getNetworkConfig(network).symbol, native: true };
  }
  if (!ethers.isAddress(tokenAddress) || await provider.getCode(tokenAddress) === '0x') throw new Error('Input token is not a contract on the selected source network');
  const token = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
  const [decimals, symbol] = await Promise.all([token.decimals(), token.symbol().catch(() => 'TOKEN')]);
  if (!Number.isInteger(Number(decimals)) || Number(decimals) > 36) throw new Error('Unsupported token decimals');
  return { decimals: Number(decimals), symbol, native: false };
}

function getLifiNetworkContext(fromNetwork, toNetwork) {
  const sourceNetwork = String(fromNetwork || '').toLowerCase();
  const destinationNetwork = String(toNetwork || fromNetwork || '').toLowerCase();
  return {
    sourceNetwork,
    destinationNetwork,
    fromConfig: getNetworkConfig(sourceNetwork),
    toConfig: getNetworkConfig(destinationNetwork)
  };
}

async function getQuote(options) {
  const { sourceNetwork, destinationNetwork, fromConfig, toConfig } =
    getLifiNetworkContext(options.fromNetwork, options.toNetwork);
  const provider = getProvider(sourceNetwork, options.rpcUrl);
  await assertNetwork(provider, sourceNetwork);
  const signer = walletSigner(options.walletName, options.password, provider);
  if (!ethers.isAddress(options.fromToken) || !ethers.isAddress(options.toToken)) throw new Error('Use verified token contract addresses; native asset address is 0x0000000000000000000000000000000000000000');
  const info = await tokenInfo(sourceNetwork, options.fromToken, provider);
  const fromAmount = parseUnitsExact(options.amount, info.decimals);
  const slippage = options.slippage === undefined ? '0.01' : String(options.slippage);
  if (!/^(0\.0*[1-9]\d*|0\.[0-9]+|1(?:\.0+)?)$/.test(slippage) || Number(slippage) > 0.5) throw new Error('LI.FI slippage must be greater than 0 and no more than 0.5 (50%)');
  const request = {
    fromChain: fromConfig.chainId.toString(),
    toChain: toConfig.chainId.toString(),
    fromToken: options.fromToken,
    toToken: options.toToken,
    fromAmount: fromAmount.toString(),
    fromAddress: signer.address,
    toAddress: options.toAddress || signer.address,
    slippage,
    slippageScope: 'route',
    integrator: process.env.LIFI_INTEGRATOR || 'agent-wallet-system'
  };
  if (!ethers.isAddress(request.toAddress)) throw new Error('Invalid destination address');
  const quote = await apiRequest('/quote', request, options);
  if (!quote.transactionRequest || !quote.estimate || !quote.action) throw new Error('LI.FI did not return an executable single-step quote. Multi-step routes are not handled by this executor.');
  if (Number(quote.action.fromChainId) !== Number(fromConfig.chainId) || Number(quote.action.toChainId) !== Number(toConfig.chainId)) throw new Error('LI.FI quote chain IDs do not match the requested networks');
  if (String(quote.action.fromAddress || '').toLowerCase() !== signer.address.toLowerCase()) throw new Error('LI.FI quote sender does not match the selected wallet');
  return {
    provider: 'lifi', request, quote, sourceNetwork: sourceNetwork,
    destinationNetwork: destinationNetwork, sender: signer.address,
    inputSymbol: info.symbol, inputAmount: options.amount, quotedAt: new Date().toISOString()
  };
}

async function approveIfRequired({ wallet, provider, quote, network, walletName, options }) {
  const tokenAddress = quote.action?.fromToken?.address;
  if (!tokenAddress || NATIVE_TOKEN_ALIASES.has(tokenAddress.toLowerCase())) return null;
  const spender = quote.estimate?.approvalAddress;
  if (!spender || !ethers.isAddress(spender)) throw new Error('LI.FI did not return estimate.approvalAddress; refusing token execution');
  assertTrustedApprovalSpender(network, spender);
  const [tokenCode, spenderCode] = await Promise.all([
    provider.getCode(tokenAddress),
    provider.getCode(spender)
  ]);
  if (tokenCode === '0x') throw new Error('LI.FI input token has no contract code on the source network');
  if (spenderCode === '0x') throw new Error('LI.FI approval spender has no contract code on the source network');

  const token = new ethers.Contract(tokenAddress, ERC20_ABI, wallet);
  const amount = BigInt(quote.action.fromAmount);
  let current = await token.allowance(wallet.address, spender);

  // Replace every pre-existing allowance, including one that appears exact.
  // This prevents a stale approval from surviving a cancelled/new route.
  // Some ERC-20 contracts (for example, USDT-style tokens) require zero first.
  if (shouldRefreshAllowance(current)) {
    const resetRequest = {
      to: tokenAddress,
      data: token.interface.encodeFunctionData('approve', [spender, 0n]),
      from: wallet.address
    };
    await provider.call(resetRequest);
    const resetGas = await provider.estimateGas(resetRequest);
    const resetGasLimit = resetGas * 120n / 100n;
    const resetFeeData = await provider.getFeeData();
    const resetFeePerGas = resetFeeData.maxFeePerGas || resetFeeData.gasPrice;
    if (!resetFeePerGas) throw new Error('Could not estimate gas price for LI.FI allowance reset');
    const resetFee = resetGasLimit * resetFeePerGas;
    if (await provider.getBalance(wallet.address) < resetFee) {
      throw new Error('Insufficient native balance to reset the existing LI.FI token allowance');
    }
    if (typeof options.confirm === 'function') {
      if (await options.confirm({
        phrase: 'RESET LI.FI APPROVAL',
        prompt: 'Reset the existing LI.FI allowance to zero before setting the exact new allowance',
        details: { network, from: wallet.address, token: tokenAddress, spender, currentAllowance: current.toString(), newAllowance: '0', estimatedFee: ethers.formatEther(resetFee) }
      }) !== true) throw new Error('LI.FI allowance reset cancelled');
    } else if (await ask('Type RESET LI.FI APPROVAL to clear the existing allowance: ') !== 'RESET LI.FI APPROVAL') {
      throw new Error('LI.FI allowance reset cancelled');
    }
    const resetTx = await token.approve(spender, 0n, { gasLimit: resetGasLimit });
    const resetReceipt = await resetTx.wait();
    if (!resetReceipt || resetReceipt.status !== 1) throw new Error('LI.FI allowance reset transaction failed');
    current = await token.allowance(wallet.address, spender);
    if (current !== 0n) throw new Error('LI.FI allowance was not reset to zero');
    recordAudit({ type: 'token.approval-reset', walletName, network, asset: quote.action.fromToken.symbol || 'TOKEN', amount: '0', to: spender, txHash: resetTx.hash, status: 'success' });
  }

  const request = { to: tokenAddress, data: token.interface.encodeFunctionData('approve', [spender, amount]), from: wallet.address };
  await provider.call(request);
  const gasLimit = await provider.estimateGas(request);
  const gasLimitWithBuffer = gasLimit * 120n / 100n;
  const feeData = await provider.getFeeData();
  const feePerGas = feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) throw new Error('Could not estimate gas price for LI.FI token approval');
  const estimatedFee = gasLimitWithBuffer * feePerGas;
  if (await provider.getBalance(wallet.address) < estimatedFee) throw new Error('Insufficient native balance for exact LI.FI token approval');
  const details = {
    network, from: wallet.address, token: tokenAddress, spender,
    allowance: current.toString(), approvalAmount: amount.toString(),
    gasLimit: gasLimitWithBuffer.toString(), estimatedFee: ethers.formatEther(estimatedFee)
  };
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase: 'APPROVE EXACT AMOUNT', prompt: 'Review the exact token allowance required by this LI.FI route', details }) !== true) throw new Error('Token approval cancelled');
  } else if (await ask('Type APPROVE EXACT AMOUNT to continue: ') !== 'APPROVE EXACT AMOUNT') throw new Error('Token approval cancelled');

  const sent = await token.approve(spender, amount, { gasLimit: gasLimitWithBuffer });
  const receipt = await sent.wait();
  if (!receipt || receipt.status !== 1) throw new Error('Token approval transaction failed');
  const approval = { tokenAddress, spender, amount, symbol: quote.action.fromToken.symbol || 'TOKEN' };
  try {
    const resultingAllowance = await token.allowance(wallet.address, spender);
    if (resultingAllowance < amount) throw new Error('LI.FI exact token allowance was not established');
  } catch (verificationError) {
    try {
      await revokeLifiApproval({ wallet, provider, approval, walletName, network });
    } catch (cleanupError) {
      throw new Error(
        verificationError.message + '; SAFETY WARNING: the newly created LI.FI token allowance may remain active because verification and automatic revocation failed: ' + cleanupError.message,
        { cause: verificationError }
      );
    }
    throw verificationError;
  }
  try {
    recordAudit({ type: 'token.approval', walletName, network, asset: approval.symbol, amount: amount.toString(), to: spender, txHash: sent.hash, status: 'success' });
  } catch (auditError) {
    approval.auditWarning = auditError.message;
  }
  return approval;
}

async function revokeLifiApproval({ wallet, provider, approval, walletName, network }) {
  if (!approval) return null;
  const token = new ethers.Contract(approval.tokenAddress, ERC20_ABI, wallet);
  const remaining = await token.allowance(wallet.address, approval.spender);
  if (remaining === 0n) return { revoked: false, alreadyZero: true };

  const request = {
    to: approval.tokenAddress,
    data: token.interface.encodeFunctionData('approve', [approval.spender, 0n]),
    from: wallet.address
  };
  await provider.call(request);
  const gasEstimate = await provider.estimateGas(request);
  const gasLimit = gasEstimate * 120n / 100n;
  const feeData = await provider.getFeeData();
  const feePerGas = feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) throw new Error('Could not estimate gas price for LI.FI approval revocation');
  const estimatedFee = gasLimit * feePerGas;
  if (await provider.getBalance(wallet.address) < estimatedFee) {
    throw new Error('Insufficient native balance to revoke the remaining LI.FI token allowance');
  }
  const sent = await token.approve(approval.spender, 0n, { gasLimit });
  const receipt = await sent.wait();
  if (!receipt || receipt.status !== 1) throw new Error('LI.FI approval revocation transaction failed');
  const finalAllowance = await token.allowance(wallet.address, approval.spender);
  if (finalAllowance !== 0n) throw new Error('LI.FI token allowance remained non-zero after revocation');
  let auditWarning;
  try {
    recordAudit({
      type: 'token.approval-revoked', walletName, network, asset: approval.symbol,
      amount: '0', to: approval.spender, txHash: sent.hash, status: 'success'
    });
  } catch (auditError) {
    auditWarning = auditError.message;
  }
  return { revoked: true, txHash: sent.hash, ...(auditWarning ? { auditWarning } : {}) };
}
async function executeQuote(options) {
  if (!options.quoteResult || options.quoteResult.provider !== 'lifi' || !options.quoteResult.request) throw new Error('Pass the quoteResult returned by getQuote()');
  const original = options.quoteResult;
  const { sourceNetwork, destinationNetwork, fromConfig, toConfig } =
    getLifiNetworkContext(original.sourceNetwork, original.destinationNetwork);
  const provider = getProvider(sourceNetwork, options.rpcUrl);
  await assertNetwork(provider, sourceNetwork);
  const wallet = walletSigner(options.walletName, options.password, provider);
  if (wallet.address.toLowerCase() !== original.sender.toLowerCase()) throw new Error('Quote belongs to a different wallet');
  const fresh = await apiRequest('/quote', original.request, options);
  if (!fresh.transactionRequest || !fresh.estimate || !fresh.action) throw new Error('Fresh LI.FI quote is not executable');
  if (Number(fresh.action.fromChainId) !== Number(fromConfig.chainId) || Number(fresh.action.toChainId) !== Number(toConfig.chainId)) throw new Error('Fresh LI.FI quote chain IDs mismatch');
  if (fresh.action.fromAddress?.toLowerCase() !== wallet.address.toLowerCase()) throw new Error('Fresh quote sender mismatch');
  if (!fresh.action.toAddress || fresh.action.toAddress.toLowerCase() !== String(original.request.toAddress).toLowerCase()) throw new Error('Fresh quote recipient does not match the requested destination');
  if (!sameTokenAddress(fresh.action.fromToken?.address, original.request.fromToken)) throw new Error('Fresh quote input token does not match the requested token');
  if (!sameTokenAddress(fresh.action.toToken?.address, original.request.toToken)) throw new Error('Fresh quote output token does not match the requested token');
  if (BigInt(fresh.action.fromAmount) !== BigInt(original.request.fromAmount)) throw new Error('Fresh quote input amount does not match the requested amount');
  const request = fresh.transactionRequest;
  if (!ethers.isAddress(request.to) || !/^0x[0-9a-fA-F]*$/.test(request.data || '0x')) throw new Error('LI.FI returned an invalid transaction request');
  assertTrustedLifiTarget(sourceNetwork, request.to);
  if (await provider.getCode(request.to) === '0x') throw new Error('LI.FI Diamond target has no contract code on the source network');
  if (request.chainId !== undefined && Number(request.chainId) !== Number(fromConfig.chainId)) throw new Error('LI.FI transaction request has an unexpected chain ID');
  if (request.from && request.from.toLowerCase() !== wallet.address.toLowerCase()) throw new Error('LI.FI transaction request sender mismatch');
  const nativeValue = validateNativeValue(fresh.action.fromToken?.address, fresh.action.fromAmount, request.value);
  await assertRecipientAllowed({
    walletName: options.walletName, network: destinationNetwork, to: fresh.action.toAddress,
    asset: original.inputSymbol, amount: original.inputAmount
  });
  const policyResult = await assertTransferAllowed({
    walletName: options.walletName, network: sourceNetwork, asset: original.inputSymbol,
    amount: original.inputAmount, to: fresh.action.toAddress, operation: 'swap-or-bridge',
    skipRecipientWhitelist: true
  });
  let approval = null;
  let sourceBroadcastAttempted = false;
  let sourceReceipt = null;
  try {
    approval = await approveIfRequired({ wallet, provider, quote: fresh, network: sourceNetwork, walletName: options.walletName, options });
    if (approval?.auditWarning) throw new Error('LI.FI approval succeeded but the audit log could not be written: ' + approval.auditWarning);
  const tx = { to: ethers.getAddress(request.to), data: request.data || '0x', value: nativeValue, from: wallet.address };
  await provider.call(tx);
  const gasEstimate = await provider.estimateGas(tx);
  const gasLimit = request.gasLimit ? BigInt(request.gasLimit) : gasEstimate * 120n / 100n;
  const feeData = await provider.getFeeData();
  const feePerGas = feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) throw new Error('Could not estimate route gas price');
  const estimatedFee = gasLimit * feePerGas;
  if (await provider.getBalance(wallet.address) < tx.value + estimatedFee) throw new Error('Insufficient native balance for route value and gas');
  const details = {
    provider: 'LI.FI', network: sourceNetwork, destinationNetwork: destinationNetwork,
    from: wallet.address, to: request.to, approvalSpender: fresh.estimate?.approvalAddress || null,
    recipient: fresh.action.toAddress,
    inputToken: fresh.action.fromToken?.symbol || fresh.action.fromToken?.address,
    outputToken: fresh.action.toToken?.symbol || fresh.action.toToken?.address,
    inputAmount: original.inputAmount, expectedOutput: fresh.estimate.toAmount,
    minimumOutput: fresh.estimate.toAmountMin, route: fresh.tool,
    nativeValueWei: tx.value.toString(), nativeValue: ethers.formatEther(tx.value),
    nativeAsset: fromConfig.symbol,
    gasLimit: gasLimit.toString(), estimatedGasFee: ethers.formatEther(estimatedFee)
  };
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase: 'EXECUTE LI.FI ROUTE', prompt: 'Review the refreshed swap/bridge route and minimum output', details }) !== true) throw new Error('LI.FI route cancelled');
  } else if (await ask('Type EXECUTE LI.FI ROUTE to broadcast: ') !== 'EXECUTE LI.FI ROUTE') throw new Error('LI.FI route cancelled');
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName: options.walletName, network: sourceNetwork, asset: original.inputSymbol });
  sourceBroadcastAttempted = true;
  const sent = await wallet.sendTransaction({ ...tx, gasLimit });
  sourceReceipt = await sent.wait();
  if (!sourceReceipt || sourceReceipt.status !== 1) throw new Error('LI.FI source-chain transaction failed');
  const sameChain = fromConfig.chainId === toConfig.chainId;
  const result = {
    txHash: sent.hash, sourceNetwork: sourceNetwork, destinationNetwork: destinationNetwork,
    expectedOutput: fresh.estimate.toAmount, minimumOutput: fresh.estimate.toAmountMin,
    status: sameChain ? 'confirmed' : 'source-confirmed-destination-pending'
  };
  try {
    recordAudit({ type: sameChain ? 'swap.broadcast' : 'bridge.broadcast', walletName: options.walletName, network: sourceNetwork, asset: original.inputSymbol, amount: original.inputAmount, to: request.to, txHash: sent.hash, reservationId: policyResult.reservationId, status: result.status });
  } catch (auditError) {
    result.auditWarning = 'LI.FI source transaction succeeded, but the audit log write failed: ' + auditError.message;
  }
  if (approval) {
    try {
      await revokeLifiApproval({ wallet, provider, approval, walletName: options.walletName, network: sourceNetwork });
      result.approvalCleanup = 'revoked-or-already-zero';
    } catch (cleanupError) {
      result.approvalCleanup = 'failed';
      result.approvalCleanupWarning = cleanupError.message;
      try {
        recordAudit({ type: 'token.approval-cleanup-failed', walletName: options.walletName, network: sourceNetwork, asset: approval.symbol, amount: approval.amount.toString(), to: approval.spender, status: 'warning' });
      } catch (_) {}
    }
  }
  return result;
  } catch (error) {
    if (approval && (!sourceBroadcastAttempted || (sourceReceipt && sourceReceipt.status !== 1))) {
      try {
        await revokeLifiApproval({ wallet, provider, approval, walletName: options.walletName, network: sourceNetwork });
      } catch (cleanupError) {
        throw new Error(
          error.message + '; SAFETY WARNING: the newly created LI.FI token allowance may remain active because automatic revocation failed: ' + cleanupError.message,
          { cause: error }
        );
      }
    } else if (approval && sourceBroadcastAttempted && !sourceReceipt) {
      throw new Error(
        error.message + '; SAFETY WARNING: source transaction broadcast status is unknown; the newly created LI.FI allowance was not revoked to avoid racing a possibly pending swap/bridge.',
        { cause: error }
      );
    }
    throw error;
  }
}

async function getStatus(txHash, fromNetwork, toNetwork, options = {}) {
  if (typeof txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error('Invalid EVM transaction hash');
  const from = getNetworkConfig(fromNetwork);
  const to = toNetwork ? getNetworkConfig(toNetwork) : null;
  return apiRequest('/status', { txHash, fromChain: from.chainId.toString(), toChain: to?.chainId.toString() }, options);
}

module.exports = {
  NATIVE_TOKEN, UNISWAP_PERMIT2_SPENDER, LIFI_DEPLOYMENTS, getLifiDeployment, getLifiNetworkContext,
  validateNativeValue, shouldRefreshAllowance, assertTrustedLifiTarget,
  assertTrustedApprovalSpender, getQuote, executeQuote, getStatus
};
