'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUnitsExact, validateSlippageBps } = require('../lib/amounts');

test('parses exact token units without floating point', () => {
  assert.equal(parseUnitsExact('1.000001', 6), 1000001n);
  assert.equal(parseUnitsExact('0.000000001', 9), 1n);
  assert.equal(parseUnitsExact('12', 0), 12n);
});

test('rejects invalid, zero, negative, and over-precision amounts', () => {
  for (const value of ['0', '-1', '+1', '1e-8', '01', '1.']) assert.throws(() => parseUnitsExact(value, 18));
  assert.throws(() => parseUnitsExact('0.0000001', 6));
  assert.throws(() => parseUnitsExact(1, 18));
});

test('slippage accepts the full 0-100% numeric range', () => {
  assert.equal(validateSlippageBps(undefined), 100);
  assert.equal(validateSlippageBps(0), 0);
  assert.equal(validateSlippageBps(50), 50);
  assert.equal(validateSlippageBps(10000), 10000);
  assert.throws(() => validateSlippageBps(10001));
  assert.throws(() => validateSlippageBps(1.5));
});
