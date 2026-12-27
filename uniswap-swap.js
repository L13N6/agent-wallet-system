'use strict';

const { ethers } = require('ethers');
const { loadWallet, ask } = require('./wallet-store');
const { getProvider, assertNetwork, getNetworkConfig } = require('./evm');
const { validateSlippageBps, parseUnitsExact } = require('./lib/amounts');
const { assertTransferAllowed, claimSpendReservationForBroadcast, recordAudit } = require('./guardrails');

const ROUTER_ABI = [
  'function swapExactTokensForETH(uint256 amountIn,uint256 amountOutMin,address[] calldata path,address to,uint256 deadline) external returns (uint256[] memory amounts)',
  'function getAmountsOut(uint256 amountIn,address[] calldata path) external view returns (uint256[] memory amounts)'
];
const ERC20_ABI = [
  'function approve(address spender,uint256 amount) returns (bool)',
  'function allowance(address owner,address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)'
];

const BASE_ROUTER = '0x4752ba5DBc23f44D87826276Bf6Fd6b1C372aD24';
const WRAPPED_NATIVE = Object.freeze({
  ethereum: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  bsc: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  polygon: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
  base: '0x4200000000000000000000000000000000000006',
  arbitrum: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  optimism: '0x4200000000000000000000000000000000000006'
});

async function confirm(options, phrase, message, details = {}) {
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase, prompt: message, details }) !== true) throw new Error('Transaction cancelled');
    return;
  }
  if (await ask(message + ' Type "' + phrase + '" to continue: ') !== phrase) throw new Error('Transaction cancelled');
}

function requiredAddress(value, label) {
  if (!ethers.isAddress(value)) throw new Error('Invalid ' + label + ' address');
  return ethers.getAddress(value);
}

function getTrustedRouters(network) {
  const trusted = network === 'base' ? [BASE_ROUTER] : [];
  const raw = process.env.AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS;
  if (!raw) return [...new Set(trusted.map((address) => address.toLowerCase()))];
  let configured;
  try { configured = JSON.parse(raw); } catch { throw new Error('AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS must be valid JSON'); }
  if (!configured || typeof configured !== 'object' || Array.isArray(configured)) {
    throw new Error('AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS must be a JSON object keyed by network');
  }
  const entries = configured[network] === undefined ? [] : configured[network];
  if (!Array.isArray(entries)) throw new Error('Trusted router entries for ' + network + ' must be an array');
  const configuredAddresses = entries.map((address) => requiredAddress(address, 'trusted router').toLowerCase());
  return [...new Set([...trusted.map((address) => address.toLowerCase()), ...configuredAddresses])];
}

function assertTrustedRouter(network, address) {
  if (!getTrustedRouters(network).includes(String(address).toLowerCase())) {
    throw new Error('Router is not in the trusted Uniswap router allowlist for ' + network);
  }
  return true;
}

function shouldRefreshAllowance(currentAllowance) { return BigInt(currentAllowance) > 0n; }

async function revokeRouterAllowance({ inputToken, provider, wallet, walletName, network, asset, chosenRouter }) {
  const remaining = await inputToken.allowance(wallet.address, chosenRouter);
  if (remaining === 0n) return { revoked: false, alreadyZero: true };
  const gasEstimate = await inputToken.approve.estimateGas(chosenRouter, 0n);
  const gasLimit = gasEstimate * 120n / 100n;
  const estimatedFee = gasLimit * await getFeePerGas(provider);
  if (await provider.getBalance(wallet.address) < estimatedFee) {
    throw new Error('Insufficient native balance to revoke the remaining Uniswap router allowance');
  }
  const revokeTx = await inputToken.approve(chosenRouter, 0n, { gasLimit });
  const receipt = await revokeTx.wait();
  if (!receipt || receipt.status !== 1) throw new Error('Uniswap router allowance revocation transaction failed');
  const finalAllowance = await inputToken.allowance(wallet.address, chosenRouter);
  if (finalAllowance !== 0n) throw new Error('Uniswap router allowance remained non-zero after revocation');
  let auditWarning;
  try {
    recordAudit({
      type: 'token.approval-revoked', walletName, network, asset,
      amount: '0', to: chosenRouter, txHash: revokeTx.hash, status: 'success'
    });
  } catch (auditError) {
    auditWarning = auditError.message;
  }
  return { revoked: true, txHash: revokeTx.hash, ...(auditWarning ? { auditWarning } : {}) };
}

async function getFeePerGas(provider) {
  const feeData = await provider.getFeeData();
  const feePerGas = feeData.maxFeePerGas || feeData.gasPrice;
  if (!feePerGas) throw new Error('RPC did not return a usable gas price');
  return feePerGas;
}

async function swap(options = {}) {
  const {
    amountIn: amountText,
    walletName,
    password,
    network = 'base',
    rpcUrl,
    expectedChainId,
    routerAddress,
    tokenIn,
    tokenOut,
    wrappedNativeAddress,
    slippageBps: requestedSlippage,
    deadlineSeconds = 1200
  } = options;

  if (!walletName || !password) throw new Error('Use an encrypted-store walletName and password; raw keys and .env keys are disabled');
  if (typeof amountText !== 'string') throw new Error('amountIn must be a decimal string');
  const slippageBps = validateSlippageBps(requestedSlippage, 100);
  if (!Number.isInteger(deadlineSeconds) || deadlineSeconds < 60 || deadlineSeconds > 3600) {
    throw new RangeError('deadlineSeconds must be between 60 and 3600');
  }

  const config = getNetworkConfig(network);
  const provider = getProvider(network, rpcUrl);
  const chainId = await assertNetwork(provider, network);
  if (expectedChainId !== undefined && BigInt(expectedChainId) !== chainId) {
    throw new Error('Configured expectedChainId does not match the selected network');
  }

  const walletData = loadWallet(walletName, password);
  if (walletData.chain && walletData.chain !== 'evm') throw new Error('Selected wallet is not an EVM wallet');
  const wallet = new ethers.Wallet(walletData.privateKey, provider);
  const chosenRouter = requiredAddress(routerAddress || (network === 'base' ? BASE_ROUTER : ''), 'router');
  assertTrustedRouter(network, chosenRouter);
  const chosenTokenIn = requiredAddress(tokenIn || '', 'input token');
  const expectedWrapped = wrappedNativeAddress || WRAPPED_NATIVE[network];
  const chosenTokenOut = requiredAddress(tokenOut || expectedWrapped || '', 'output token');
  if (!expectedWrapped || chosenTokenOut.toLowerCase() !== expectedWrapped.toLowerCase()) {
    throw new Error('This helper requires tokenOut to equal the configured wrapped-native token for the selected chain');
  }

  const [routerCode, inputCode, outputCode] = await Promise.all([
    provider.getCode(chosenRouter),
    provider.getCode(chosenTokenIn),
    provider.getCode(chosenTokenOut)
  ]);
  if (routerCode === '0x') throw new Error('Router address has no contract code on the selected chain');
  if (inputCode === '0x' || outputCode === '0x') throw new Error('Input or output token has no contract code');

  const router = new ethers.Contract(chosenRouter, ROUTER_ABI, wallet);
  const inputToken = new ethers.Contract(chosenTokenIn, ERC20_ABI, wallet);
  const outputToken = new ethers.Contract(chosenTokenOut, ERC20_ABI, provider);
  const [inputDecimals, outputDecimals, inputSymbol] = await Promise.all([
    inputToken.decimals(),
    outputToken.decimals(),
    inputToken.symbol().catch(() => 'TOKEN')
  ]);
  // swapExactTokensForETH unwraps the wrapped-native route output to the chain's gas asset.
  const outputSymbol = config.symbol;
  if (Number(inputDecimals) > 36 || Number(outputDecimals) > 36) throw new Error('Unsupported token decimals');

  const amountIn = parseUnitsExact(amountText, Number(inputDecimals));
  const balance = await inputToken.balanceOf(wallet.address);
  if (balance < amountIn) throw new Error('Insufficient ' + inputSymbol + ' balance');

  const path = [chosenTokenIn, chosenTokenOut];
  const quotedAmounts = await router.getAmountsOut(amountIn, path);
  const quotedOut = quotedAmounts[quotedAmounts.length - 1];
  const amountOutMin = quotedOut * BigInt(10000 - slippageBps) / 10000n;
  const deadline = Math.floor(Date.now() / 1000) + deadlineSeconds;
  let allowance = await inputToken.allowance(wallet.address, chosenRouter);
  // Reset every pre-existing allowance so the swap only relies on a fresh exact approval.
  const needsApproval = shouldRefreshAllowance(allowance);
  const policyResult = await assertTransferAllowed({ walletName, network, asset: inputSymbol, amount: amountText, to: wallet.address, operation: 'swap' });

  console.log('Network: ' + network + ' (chainId ' + chainId + ')');
  console.log('Wallet: ' + wallet.address);
  console.log('Router: ' + chosenRouter);
  console.log('Input: ' + amountText + ' ' + inputSymbol + ' (' + chosenTokenIn + ')');
  console.log('Expected output: ' + ethers.formatUnits(quotedOut, Number(outputDecimals)) + ' ' + outputSymbol);
  console.log('Minimum output: ' + ethers.formatUnits(amountOutMin, Number(outputDecimals)) + ' ' + outputSymbol);
  console.log('Slippage: ' + (slippageBps / 100) + '%');
  console.log('Deadline: ' + new Date(deadline * 1000).toISOString());

  let approvalCreated = false;
  let swapBroadcastAttempted = false;
  let swapReceipt = null;
  try {
  if (needsApproval) {
    if (allowance > 0n) {
      const resetGas = await inputToken.approve.estimateGas(chosenRouter, 0n);
      const resetFee = resetGas * 120n / 100n * await getFeePerGas(provider);
      if (await provider.getBalance(wallet.address) < resetFee) {
        throw new Error('Insufficient native balance to reset the existing token allowance');
      }
      console.log('Existing non-zero allowance must be reset before setting a new exact allowance.');
      console.log('Estimated reset gas: ' + ethers.formatEther(resetFee) + ' ' + config.symbol);
      await confirm(options, 'RESET APPROVAL', 'Reset the existing allowance for router ' + chosenRouter + ' to zero', {
        network, chainId: chainId.toString(), wallet: wallet.address, token: chosenTokenIn,
        router: chosenRouter, currentAllowance: allowance.toString(), newAllowance: '0'
      });
      const resetTx = await inputToken.approve(chosenRouter, 0n, { gasLimit: resetGas * 120n / 100n });
      const resetReceipt = await resetTx.wait();
      if (!resetReceipt || resetReceipt.status !== 1) throw new Error('Allowance reset failed');
      allowance = await inputToken.allowance(wallet.address, chosenRouter);
      if (allowance !== 0n) throw new Error('Allowance was not reset to zero');
    }

    const approvalGas = await inputToken.approve.estimateGas(chosenRouter, amountIn);
    const approvalFee = approvalGas * 120n / 100n * await getFeePerGas(provider);
    if (await provider.getBalance(wallet.address) < approvalFee) {
      throw new Error('Insufficient native balance for exact token approval gas');
    }
    console.log('Approval will be limited to exactly ' + amountText + ' ' + inputSymbol + '.');
    console.log('Estimated approval gas: ' + ethers.formatEther(approvalFee) + ' ' + config.symbol);
    await confirm(options, 'APPROVE', 'Approve exactly ' + amountText + ' ' + inputSymbol + ' for router ' + chosenRouter, {
      network, chainId: chainId.toString(), wallet: wallet.address, token: chosenTokenIn,
      tokenSymbol: inputSymbol, amount: amountText, router: chosenRouter, allowance: amountIn.toString()
    });
    const approvalTx = await inputToken.approve(chosenRouter, amountIn, { gasLimit: approvalGas * 120n / 100n });
    const approvalReceipt = await approvalTx.wait();
    if (!approvalReceipt || approvalReceipt.status !== 1) throw new Error('Token approval failed');
    approvalCreated = true;
    recordAudit({ type: 'token.approval', walletName, network, asset: inputSymbol, amount: amountText, to: chosenRouter, txHash: approvalTx.hash, status: 'success' });
    allowance = await inputToken.allowance(wallet.address, chosenRouter);
    if (allowance < amountIn) throw new Error('Token allowance did not reach the required amount');
  }

  const swapRequest = await router.swapExactTokensForETH.populateTransaction(
    amountIn, amountOutMin, path, wallet.address, deadline
  );
  const estimatedGas = await provider.estimateGas({ ...swapRequest, from: wallet.address });
  const gasLimit = estimatedGas * 120n / 100n;
  const estimatedFee = gasLimit * await getFeePerGas(provider);
  if (await provider.getBalance(wallet.address) < estimatedFee) throw new Error('Insufficient native balance for swap gas');

  console.log('Estimated swap gas: ' + ethers.formatEther(estimatedFee) + ' ' + config.symbol);
  await confirm(options, 'SWAP', 'Execute swap with minimum output ' + ethers.formatUnits(amountOutMin, Number(outputDecimals)) + ' ' + outputSymbol, {
    network, chainId: chainId.toString(), wallet: wallet.address, router: chosenRouter,
    tokenIn: chosenTokenIn, tokenInSymbol: inputSymbol, amountIn: amountText,
    tokenOut: chosenTokenOut, tokenOutSymbol: outputSymbol,
    expectedOutput: ethers.formatUnits(quotedOut, Number(outputDecimals)),
    minimumOutput: ethers.formatUnits(amountOutMin, Number(outputDecimals)),
    slippageBps, estimatedGas: gasLimit.toString(), estimatedFee: ethers.formatEther(estimatedFee), deadline
  });
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network, asset: inputSymbol });
  swapBroadcastAttempted = true;
  const tx = await wallet.sendTransaction({ ...swapRequest, gasLimit });
  swapReceipt = await tx.wait();
  if (!swapReceipt || swapReceipt.status !== 1) throw new Error('Swap transaction failed on-chain');

  const result = {
    hash: tx.hash,
    blockNumber: swapReceipt.blockNumber,
    chainId: chainId.toString(),
    amountIn: amountText,
    expectedAmountOut: ethers.formatUnits(quotedOut, Number(outputDecimals)),
    minimumAmountOut: ethers.formatUnits(amountOutMin, Number(outputDecimals)),
    slippageBps
  };
  if (approvalCreated) {
    try {
      const cleanup = await revokeRouterAllowance({ inputToken, provider, wallet, walletName, network, asset: inputSymbol, chosenRouter });
      result.approvalCleanup = 'revoked-or-already-zero';
      if (cleanup?.auditWarning) result.auditWarning = 'Approval was revoked, but the audit log write failed: ' + cleanup.auditWarning;
    } catch (cleanupError) {
      result.approvalCleanup = 'failed';
      result.approvalCleanupWarning = cleanupError.message;
      try {
        recordAudit({ type: 'token.approval-cleanup-failed', walletName, network, asset: inputSymbol, amount: amountText, to: chosenRouter, status: 'warning' });
      } catch (_) {}
    }
  }
  try {
    recordAudit({ type: 'swap.broadcast', walletName, network, asset: inputSymbol, amount: amountText, to: chosenRouter, txHash: tx.hash, reservationId: policyResult.reservationId, status: 'success' });
  } catch (auditError) {
    result.auditWarning = 'Swap confirmed, but audit log write failed: ' + auditError.message;
  }
  console.log('Swap confirmed: ' + tx.hash + ' (block ' + swapReceipt.blockNumber + ')');
  return result;
  } catch (error) {
    if (approvalCreated && (!swapBroadcastAttempted || (swapReceipt && swapReceipt.status !== 1))) {
      try {
        await revokeRouterAllowance({ inputToken, provider, wallet, walletName, network, asset: inputSymbol, chosenRouter });
      } catch (cleanupError) {
        throw new Error(
          error.message + '; SAFETY WARNING: the newly created exact router allowance may remain active because automatic revocation failed: ' + cleanupError.message,
          { cause: error }
        );
      }
    } else if (approvalCreated && swapBroadcastAttempted && !swapReceipt) {
      throw new Error(
        error.message + '; SAFETY WARNING: swap broadcast status is unknown; the newly created exact router allowance was not revoked to avoid racing a possibly pending swap.',
        { cause: error }
      );
    }
    throw error;
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  (async () => {
    if (!args[0] || !args[1]) throw new Error('Usage: node uniswap-swap.js <amount> <wallet-name>');
    const password = await ask('Wallet-store password: ', true);
    await swap({ amountIn: args[0], walletName: args[1], password });
  })().catch((error) => {
    console.error(error.shortMessage || error.message);
    process.exitCode = 1;
  });
}

module.exports = { swap, validateSlippageBps, confirm, getTrustedRouters, assertTrustedRouter, revokeRouterAllowance, shouldRefreshAllowance };
