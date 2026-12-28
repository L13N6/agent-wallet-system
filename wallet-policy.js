'use strict';

const { readAuthorizationMode } = require('./guardrails');

function get() {
  return readAuthorizationMode();
}

module.exports = { get };
