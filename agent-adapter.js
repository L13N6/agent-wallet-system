'use strict';

const evm = require('./evm');
const solana = require('./solana');
const { swap } = require('./uniswap-swap');

/**
 * Framework-neutral API for agent runtimes.
 * getPassword must use the host's secure secret input/store.
 * confirm must display the prompt to the user and resolve true only after approval.
 * Passwords, keys and decrypted wallet objects must never be sent to the LLM.
 */
function createAgentAdapter({ getPassword, confirm }) {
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
      async transferNative(walletName, to, amount, network = 'base') {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return evm.transferNative(walletName, password, to, amount, network, { confirm });
      },
      async transferToken(walletName, token, to, amount, network = 'base') {
        const password = await passwordFor(walletName, network, 'sign-transaction');
        return evm.transferToken(walletName, password, token, to, amount, network, { confirm });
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
    })
  });
}

module.exports = { createAgentAdapter };
