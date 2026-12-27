'use strict';

const { ethers } = require('ethers');
const { loadWallet, ask } = require('./wallet-store');
const { getProvider, assertNetwork } = require('./evm');
const { recordAudit } = require('./guardrails');

const TOKEN_ABI = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function owner() view returns (address)',
  'function paused() view returns (bool)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)'
];

function getWallet(walletName, password, provider) {
  const stored = loadWallet(walletName, password);
  if (stored.chain !== 'evm') throw new Error(`Wallet '${walletName}' is not an EVM wallet`);
  return new ethers.Wallet(stored.privateKey, provider);
}

async function scanToken(network, tokenAddress, options = {}) {
  if (!ethers.isAddress(tokenAddress)) throw new Error('Invalid EVM token address');
  const provider = getProvider(network, options.rpcUrl);
  await assertNetwork(provider, network);
  const code = await provider.getCode(tokenAddress);
  if (code === '0x') return { network, token: ethers.getAddress(tokenAddress), status: 'blocked', action: 'block', findings: ['No contract bytecode exists at this address on the selected network'] };
  const contract = new ethers.Contract(tokenAddress, TOKEN_ABI, provider);
  const [name, symbol, decimals, totalSupply, owner, paused] = await Promise.all([
    contract.name().catch(() => null), contract.symbol().catch(() => null), contract.decimals().catch(() => null),
    contract.totalSupply().catch(() => null), contract.owner().catch(() => null), contract.paused().catch(() => null)
  ]);
  const findings = [];
  if (owner && owner !== ethers.ZeroAddress) findings.push('Contract exposes a non-zero owner() value; owner privileges were not independently reviewed');
  if (paused === true) findings.push('Contract reports paused() = true');
  if (name === null || symbol === null || decimals === null) findings.push('One or more common ERC-20 metadata methods are unavailable');
  if (findings.length === 0) findings.push('Basic on-chain metadata checks completed; this does not establish that the token is safe');
  const providerResult = typeof options.riskProvider === 'function' ? await options.riskProvider({ network, tokenAddress: ethers.getAddress(tokenAddress) }) : null;
  return {
    network, token: ethers.getAddress(tokenAddress), name, symbol,
    decimals: decimals === null ? null : Number(decimals), totalSupply: totalSupply === null ? null : totalSupply.toString(),
    owner, paused, bytecodeLength: (code.length - 2) / 2,
    status: providerResult ? 'provider-enriched' : 'unverified',
    action: providerResult?.action || 'warn', findings, externalRiskResult: providerResult
  };
}

async function scanTransaction(network, transaction, options = {}) {
  const provider = getProvider(network, options.rpcUrl);
  await assertNetwork(provider, network);
  if (!transaction || !ethers.isAddress(transaction.to)) throw new Error('Transaction target must be a valid EVM address');
  const request = {
    to: ethers.getAddress(transaction.to), data: transaction.data || '0x',
    value: transaction.value ? BigInt(transaction.value) : 0n,
    ...(transaction.from ? { from: ethers.getAddress(transaction.from) } : {})
  };
  try {
    const [result, gas] = await Promise.all([provider.call(request), provider.estimateGas(request)]);
    return { network, simulation: 'passed', gasEstimate: gas.toString(), returnData: result };
  } catch (error) {
    return { network, simulation: 'failed', action: 'block', error: error.shortMessage || error.message };
  }
}

async function scanApprovals(network, ownerAddress, approvals, options = {}) {
  if (!ethers.isAddress(ownerAddress)) throw new Error('Invalid owner address');
  if (!Array.isArray(approvals) || approvals.length === 0) throw new Error('Provide token/spender pairs to inspect; a chain cannot enumerate every approval without an indexer');
  const provider = getProvider(network, options.rpcUrl);
  await assertNetwork(provider, network);
  const results = [];
  for (const item of approvals) {
    if (!ethers.isAddress(item.token) || !ethers.isAddress(item.spender)) throw new Error('Invalid token/spender address pair');
    const token = new ethers.Contract(item.token, TOKEN_ABI, provider);
    const [allowance, symbol] = await Promise.all([token.allowance(ownerAddress, item.spender), token.symbol().catch(() => 'TOKEN')]);
    results.push({ token: ethers.getAddress(item.token), spender: ethers.getAddress(item.spender), symbol, allowance: allowance.toString(), revocationRecommended: allowance > 0n });
  }
  return { network, owner: ethers.getAddress(ownerAddress), approvals: results };
}

async function revokeApproval(walletName, password, network, tokenAddress, spenderAddress, options = {}) {
  if (!ethers.isAddress(tokenAddress) || !ethers.isAddress(spenderAddress)) throw new Error('Invalid token or spender address');
  const provider = getProvider(network, options.rpcUrl);
  await assertNetwork(provider, network);
  const wallet = getWallet(walletName, password, provider);
  const token = new ethers.Contract(tokenAddress, TOKEN_ABI, wallet);
  const allowance = await token.allowance(wallet.address, spenderAddress);
  if (allowance === 0n) return { network, token: ethers.getAddress(tokenAddress), spender: ethers.getAddress(spenderAddress), status: 'already-zero' };
  const data = token.interface.encodeFunctionData('approve', [spenderAddress, 0n]);
  const request = { to: ethers.getAddress(tokenAddress), data, from: wallet.address };
  await provider.call(request);
  const gasLimit = await provider.estimateGas(request) * 120n / 100n;
  const details = { network, from: wallet.address, token: ethers.getAddress(tokenAddress), spender: ethers.getAddress(spenderAddress), currentAllowance: allowance.toString(), newAllowance: '0', gasLimit: gasLimit.toString() };
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase: 'REVOKE APPROVAL', prompt: 'Review token approval revocation', details }) !== true) throw new Error('Approval revocation cancelled');
  } else if (await ask('Type REVOKE APPROVAL to continue: ') !== 'REVOKE APPROVAL') throw new Error('Approval revocation cancelled');
  const tx = await token.approve(spenderAddress, 0n, { gasLimit });
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error('Approval revocation transaction failed');
  recordAudit({ type: 'approval.revoked', walletName, network, asset: 'ERC20', to: spenderAddress, txHash: tx.hash, status: 'success' });
  return { network, token: ethers.getAddress(tokenAddress), spender: ethers.getAddress(spenderAddress), txHash: tx.hash, status: 'success' };
}

async function scanDapp(url, riskProvider) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Invalid DApp URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('DApp scan only accepts http or https URLs');
  if (typeof riskProvider !== 'function') return { url: parsed.toString(), status: 'not-scanned', action: 'warn', message: 'No phishing intelligence provider is configured; URL reputation is unknown.' };
  return riskProvider({ kind: 'dapp', url: parsed.toString() });
}

module.exports = { scanToken, scanTransaction, scanApprovals, revokeApproval, scanDapp };
