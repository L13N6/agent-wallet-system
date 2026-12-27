'use strict';

const { recordAudit, readAuditLog } = require('./guardrails');

function list(options = {}) {
  const limit = options.limit || 100;
  return readAuditLog(limit).filter((event) =>
    (!options.walletName || event.walletName === options.walletName) &&
    (!options.network || event.network === options.network) &&
    (!options.type || event.type === options.type)
  );
}

module.exports = { append: recordAudit, list };
