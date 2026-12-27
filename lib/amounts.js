'use strict';

function parseUnitsExact(value, decimals) {
  if (typeof value !== 'string') {
    throw new TypeError('Amount must be a decimal string to avoid floating-point precision loss');
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError('Invalid token decimals');
  }
  const input = value.trim();
  if (!/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(input)) {
    throw new Error('Invalid amount format: ' + value);
  }
  const [wholeText, fractionText = ''] = input.split('.');
  if (fractionText.length > decimals) {
    throw new Error('Amount has more fractional digits than the asset supports');
  }
  const scale = 10n ** BigInt(decimals);
  const fraction = fractionText ? BigInt(fractionText.padEnd(decimals, '0')) : 0n;
  const result = BigInt(wholeText) * scale + fraction;
  if (result <= 0n) throw new Error('Amount must be greater than zero');
  return result;
}

function validateSlippageBps(value, fallback = 100) {
  const bps = value === undefined ? fallback : value;
  if (!Number.isInteger(bps) || bps < 1 || bps > 1000) {
    throw new RangeError('slippageBps must be an integer between 1 and 1000 (0.01%-10%)');
  }
  return bps;
}

module.exports = { parseUnitsExact, validateSlippageBps };
