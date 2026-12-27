'use strict';

const { readPolicy, writePolicy } = require('./guardrails');

function get() {
  return readPolicy() || { version: 1, default: {}, wallets: {} };
}

function set(policy) {
  writePolicy(policy);
  return { status: 'saved', policy: readPolicy() };
}

module.exports = { get, set };
