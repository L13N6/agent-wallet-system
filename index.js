'use strict';

module.exports = Object.freeze({
  walletStore: require('./wallet-store'),
  evm: require('./evm'),
  solana: require('./solana'),
  swap: require('./uniswap-swap'),
  createAgentAdapter: require('./agent-adapter').createAgentAdapter,
  createAgentApiHandler: require('./agent-api').createAgentApiHandler,
  sui: require('./sui'),
  bitcoin: require('./bitcoin'),
  lifi: require('./lifi'),
  portfolio: require('./portfolio'),
  security: require('./security'),
  auditLog: require('./audit-log'),
  walletManager: require('./wallet-manager'),
  walletPolicy: require('./wallet-policy')
});
