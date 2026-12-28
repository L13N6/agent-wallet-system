'use strict';

const evm = require('./evm');
const solana = require('./solana');
const { swap } = require('./uniswap-swap');
const sui = require('./sui');
const bitcoin = require('./bitcoin');
const lifi = require('./lifi');
const portfolio = require('./portfolio');
const security = require('./security');
const walletManager = require('./wallet-manager');
const walletPolicy = require('./wallet-policy');
const auditLog = require('./audit-log');
const guardrails = require('./guardrails');

/**
 * Framework-neutral API for agent runtimes.
 * getPassword must use the host's secure secret input/store.
 * confirm must display the prompt to the user and resolve true only after approval.
 * Passwords, keys and decrypted wallet objects must never be sent to the LLM.
 */
function createEvmIntentCallbacks({ getPassword, allowedWallets, evmModule = evm }) {
  if (typeof getPassword !== 'function') throw new TypeError('getPassword callback is required');
  if (!Array.isArray(allowedWallets) || allowedWallets.length === 0 ||
      allowedWallets.some((name) => typeof name !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(name)) ||
      new Set(allowedWallets).size !== allowedWallets.length) {
    throw new TypeError('allowedWallets must be a non-empty list of unique wallet names explicitly enabled for this agent');
  }
  if (!evmModule || !['prepareTransferIntent', 'executePreparedTransfer', 'revalidatePreparedTransfer', 'releasePreparedTransfer'].every((key) => typeof evmModule[key] === 'function')) {
    throw new TypeError('An EVM intent module is required');
  }
  const walletAllowlist = new Set(allowedWallets);
  function assertAllowedWallet(walletName) {
    if (typeof walletName !== 'string' || !walletAllowlist.has(walletName)) {
      throw new Error('This agent is not authorized to use the requested wallet');
    }
  }
  async function securePassword(walletName, network, purpose) {
    const password = await getPassword({ walletName, network, purpose });
    if (typeof password !== 'string' || password.length === 0) throw new Error('Secure password provider returned no password');
    return password;
  }
  return Object.freeze({
    async prepare({ request }) {
      assertAllowedWallet(request?.walletName);
      const password = await securePassword(request.walletName, request.network, 'prepare-cloud-transaction');
      return evmModule.prepareTransferIntent(request, password);
    },
    async execute({ executionPayload, payloadHash }) {
      assertAllowedWallet(executionPayload?.walletName);
      const password = await securePassword(executionPayload.walletName, executionPayload.network, 'execute-approved-transaction');
      return evmModule.executePreparedTransfer(executionPayload, password, payloadHash);
    },
    async revalidatePolicy({ executionPayload, policyHash }) {
      assertAllowedWallet(executionPayload?.walletName);
      return evmModule.revalidatePreparedTransfer(executionPayload, policyHash);
    },
    async releaseReservations({ executionPayload }) {
      assertAllowedWallet(executionPayload?.walletName);
      return evmModule.releasePreparedTransfer(executionPayload);
    }
  });
}

function createAgentAdapter({ getPassword, confirm, getImportSecret }) {
  if (typeof getPassword !== 'function') throw new TypeError('getPassword callback is required');
  if (typeof confirm !== 'function') throw new TypeError('confirm callback is required');

  async function passwordFor(walletName, network, purpose) {
    const password = await getPassword({ walletName, network, purpose });
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error('Secure password provider returned no password');
    }
    return password;
  }

  return Object.freeze({
    evm: Object.freeze({
      async getBalance(walletName, network = 'base') {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return evm.getBalance(walletName, password, network);
      },
      async transferNative(walletName, to, amount, network = 'base', options = {}) {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return evm.transferNative(walletName, password, to, amount, network, {
          confirm,
          requirePolicy: options.requirePolicy === true
        });
      },
      async transferToken(walletName, token, to, amount, network = 'base', options = {}) {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return evm.transferToken(walletName, password, token, to, amount, network, {
          confirm,
          requirePolicy: options.requirePolicy === true
        });
      },
      async swap(options) {
        const network = options.network || 'base';
        const password = await passwordFor(options.walletName, network, 'sign-swap');
        return swap({ ...options, password, confirm });
      }
    }),
    solana: Object.freeze({
      async getBalance(walletName, network = 'mainnet') {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return solana.getBalance(walletName, password, network);
      },
      async transfer(walletName, to, amount, network = 'mainnet') {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return solana.transfer(walletName, password, to, amount, network, { confirm });
      },
      async transferToken(walletName, mint, to, amount, network = 'mainnet') {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return solana.transferToken(walletName, password, mint, to, amount, network, { confirm });
      }
    }),
    sui: Object.freeze({
      async createWallet(walletName, network = 'mainnet') {
        const password = await passwordFor(walletName, network, 'create-wallet');
        return sui.createWallet(walletName, password, network);
      },
      async getBalance(walletName, network = 'mainnet') {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return sui.getBalance(walletName, password, network);
      },
      async getObjects(walletName, network = 'mainnet', options = {}) {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return sui.getObjects(walletName, password, network, options);
      },
      async transfer(walletName, to, amount, network = 'mainnet', options = {}) {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return sui.transfer(walletName, password, to, amount, network, { ...options, confirm });
      }
    }),
    bitcoin: Object.freeze({
      async createWallet(walletName, network = 'mainnet') {
        const password = await passwordFor(walletName, network, 'create-wallet');
        return bitcoin.createWallet(walletName, password, network);
      },
      async getBalance(walletName, network = 'mainnet', options = {}) {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return bitcoin.getBalance(walletName, password, network, options);
      },
      async getUtxos(walletName, network = 'mainnet', options = {}) {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return bitcoin.getUtxos(walletName, password, network, options);
      },
      async getHistory(walletName, network = 'mainnet', options = {}) {
        const password = await passwordFor(walletName, network, 'read-wallet');
        return bitcoin.getHistory(walletName, password, network, options);
      },
      async transfer(walletName, to, amount, network = 'mainnet', options = {}) {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return bitcoin.transfer(walletName, password, to, amount, network, { ...options, confirm });
      }
    }),
    lifi: Object.freeze({
      async getQuote(options) {
        const password = await passwordFor(options.walletName, options.fromNetwork, 'quote-route');
        return lifi.getQuote({ ...options, password });
      },
      async executeQuote(options) {
        const password = await passwordFor(options.walletName, options.quoteResult?.sourceNetwork, 'sign-route');
        return lifi.executeQuote({ ...options, password, confirm });
      },
      getStatus: lifi.getStatus
    }),
    portfolio: Object.freeze({
      async getWallet(walletName, options = {}) {
        const password = await passwordFor(walletName, options.network || 'multi-chain', 'read-wallet');
        return portfolio.getWalletPortfolio(walletName, password, options);
      },
      getPublic: portfolio.getPublicPortfolio
    }),
    security: Object.freeze({
      scanToken: security.scanToken,
      scanTransaction: security.scanTransaction,
      scanApprovals: security.scanApprovals,
      scanDapp: security.scanDapp,
      async revokeApproval(walletName, network, token, spender, options = {}) {
        const password = await passwordFor(walletName, network, 'revoke-token-approval');
        return security.revokeApproval(walletName, password, network, token, spender, { ...options, confirm });
      }
    }),
    wallets: Object.freeze({
      async import(walletName, chain, network = 'mainnet') {
        if (typeof getImportSecret !== 'function') throw new Error('A secure getImportSecret callback is required for wallet imports');
        if (!['evm', 'solana', 'sui', 'bitcoin'].includes(chain)) throw new Error('Unsupported wallet family');
        const secret = await getImportSecret({ walletName, chain, network, purpose: 'import-wallet' });
        if (typeof secret !== 'string' || secret.trim().length === 0) throw new Error('Secure import-secret provider returned no secret');
        const password = await passwordFor(walletName, network, 'import-wallet');
        if (await confirm({ phrase: 'IMPORT WALLET', prompt: 'Import the supplied ' + chain + ' recovery material into the encrypted wallet store', details: { walletName, chain, network } }) !== true) throw new Error('Wallet import cancelled');
        if (chain === 'evm') return walletManager.importEvmPrivateKey(walletName, secret.trim(), password);
        if (chain === 'solana') return walletManager.importSolanaSecretKey(walletName, secret.trim(), password);
        if (chain === 'sui') return walletManager.importSuiSecretKey(walletName, secret.trim(), password, network);
        return walletManager.importBitcoinMnemonic(walletName, secret, password, network);
      },
      async create(walletName, chain, network = 'mainnet') {
        if (!['evm', 'solana', 'sui', 'bitcoin'].includes(chain)) throw new Error('Unsupported wallet family');
        const password = await passwordFor(walletName, network, 'create-wallet');
        if (await confirm({ phrase: 'CREATE WALLET', prompt: 'Create a new encrypted ' + chain + ' wallet named ' + walletName, details: { walletName, chain, network } }) !== true) throw new Error('Wallet creation cancelled');
        let result;
        if (chain === 'evm') result = require('./generate').generateWallet(walletName, password);
        else if (chain === 'solana') result = await require('./generate-solana').generateSolanaWallet(walletName, password);
        else if (chain === 'sui') result = await sui.createWallet(walletName, password, network);
        else result = await bitcoin.createWallet(walletName, password, network);
        return { walletName, chain, network, ...result };
      },
      async list() {
        const password = await passwordFor('__wallet_store__', 'local', 'list-wallets');
        return walletManager.list(password);
      },
      async getAddress(walletName, options = {}) {
        const password = await passwordFor(walletName, options.network || 'local', 'read-wallet');
        return walletManager.getAddress(walletName, password, options);
      },
      async remove(walletName) {
        const password = await passwordFor(walletName, 'local', 'delete-wallet');
        if (await confirm({ phrase: 'DELETE WALLET', prompt: 'Permanently remove wallet ' + walletName + ' from the encrypted store', details: { walletName } }) !== true) throw new Error('Wallet deletion cancelled');
        return walletManager.remove(walletName, password);
      },
      async exportRecovery(walletName) {
        const password = await passwordFor(walletName, 'local', 'export-recovery');
        return walletManager.exportRecoveryMaterial(walletName, password);
      }
    }),
    policy: Object.freeze({
      get: walletPolicy.get,
      async set(policy) {
        if (await confirm({ phrase: 'UPDATE WALLET POLICY', prompt: 'Apply the supplied local wallet spending policy', details: { policy } }) !== true) throw new Error('Policy update cancelled');
        return walletPolicy.set(policy);
      }
    }),
    audit: Object.freeze({ list: auditLog.list })
  });
}

module.exports = { createAgentAdapter, createEvmIntentCallbacks };
