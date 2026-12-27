'use strict';

module.exports = Object.freeze({
  walletStore: require('./wallet-store'),
  evm: require('./evm'),
  solana: require('./solana'),
  swap: require('./uniswap-swap'),
  createAgentAdapter: require('./agent-adapter').createAgentAdapter,
  createEvmIntentCallbacks: require('./agent-adapter').createEvmIntentCallbacks,
  createAgentApiHandler: require('./agent-api').createAgentApiHandler,
  createRemoteApiHandler: require('./remote-api').createRemoteApiHandler,
  transactionIntents: require('./transaction-intents'),
  createAgentTransactionHandler: require('./transaction-api').createAgentTransactionHandler,
  createOwnerApprovalHandler: require('./transaction-api').createOwnerApprovalHandler,
  createConversationReplyHandler: require('./transaction-api').createConversationReplyHandler,
  sui: require('./sui'),
  bitcoin: require('./bitcoin'),
  lifi: require('./lifi'),
  portfolio: require('./portfolio'),
  security: require('./security'),
  auditLog: require('./audit-log'),
  walletManager: require('./wallet-manager'),
  walletPolicy: require('./wallet-policy')
});
