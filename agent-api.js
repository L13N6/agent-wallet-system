'use strict';

const crypto = require('crypto');
const { registerHandlerCredentials } = require('./auth-credentials');
const { isSecretFieldName } = require('./secret-fields');

class ApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function assertSafeResponse(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return;
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    throw new Error('Binary response data is not allowed');
  }
  if (seen.has(value)) throw new Error('Circular response data is not allowed');
  seen.add(value);
  for (const [key, child] of Object.entries(value)) {
    if (isSecretFieldName(key)) {
      throw new Error('A response contained a prohibited secret field');
    }
    assertSafeResponse(child, seen);
  }
  seen.delete(value);
}

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const match = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return match && typeof match[1] === 'string' ? match[1] : '';
}

function getMethod(event) {
  return String(event?.requestContext?.http?.method || event?.httpMethod || '').toUpperCase();
}

function getPath(event) {
  const rawPath = event?.rawPath || event?.path || '/';
  try {
    return new URL(rawPath, 'https://agent-wallet.invalid').pathname;
  } catch (_) {
    throw new ApiError(400, 'Invalid request path');
  }
}

function decodePathSegments(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') ||
      pathname.includes('//') || pathname.length < 2 || pathname.endsWith('/')) {
    throw new ApiError(404, 'Resource not found');
  }
  try {
    return pathname.slice(1).split('/').map((part) => {
      const decoded = decodeURIComponent(part);
      if (!decoded || decoded.includes('/') || decoded.includes('\\') ||
          decoded === '.' || decoded === '..') throw new Error('Invalid path segment');
      return decoded;
    });
  } catch (_) {
    throw new ApiError(400, 'Invalid request path encoding');
  }
}

function parseQuery(event) {
  const raw = typeof event?.rawQueryString === 'string'
    ? event.rawQueryString
    : (typeof event?.queryStringParameters === 'object' && event.queryStringParameters
      ? new URLSearchParams(event.queryStringParameters).toString()
      : '');
  const params = new URLSearchParams(raw);
  const result = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    if (values.length !== 1) throw new ApiError(400, 'Duplicate query parameters are not allowed');
    result[key] = values[0];
  }
  return result;
}

function allowQuery(query, allowed) {
  for (const key of Object.keys(query)) {
    if (!allowed.includes(key)) throw new ApiError(400, 'Unsupported query parameter');
  }
}

function validateWalletName(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(name)) {
    throw new ApiError(400, 'Invalid wallet name');
  }
  return name;
}

function validateNetwork(network, fallback) {
  if (network === undefined) return fallback;
  if (typeof network !== 'string' || network.length < 1 || network.length > 64 || !/^[a-zA-Z0-9._-]+$/.test(network)) {
    throw new ApiError(400, 'Invalid network');
  }
  return network;
}

function response(statusCode, payload, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...extraHeaders
    },
    body: JSON.stringify(payload, (_key, value) => typeof value === 'bigint' ? value.toString() : value)
  };
}

function createAgentApiHandler({ adapter, bearerToken }) {
  if (!adapter || typeof adapter !== 'object') throw new TypeError('An agent adapter is required');
  if (typeof bearerToken !== 'string' || Buffer.byteLength(bearerToken, 'utf8') < 32) {
    throw new TypeError('bearerToken must contain at least 32 UTF-8 bytes');
  }

  const expectedTokenHash = crypto.createHash('sha256').update(bearerToken, 'utf8').digest();

  function isAuthorized(event) {
    const authorization = getHeader(event?.headers, 'authorization');
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
    if (!match) return false;
    const suppliedHash = crypto.createHash('sha256').update(match[1], 'utf8').digest();
    return crypto.timingSafeEqual(expectedTokenHash, suppliedHash);
  }

  async function executeRead(segments, query) {
    if (segments[0] !== 'v1') throw new ApiError(404, 'Resource not found');
    if (segments.length === 2 && segments[1] === 'capabilities') {
      allowQuery(query, []);
      return {
        apiVersion: '1',
        access: 'read-only',
        writeOperationsEnabled: false,
        endpoints: [
          'GET /v1/capabilities',
          'GET /v1/wallets',
          'GET /v1/wallets/{walletName}/address',
          'GET /v1/balances/{chain}/{walletName}',
          'GET /v1/portfolio/{walletName}',
          'GET /v1/audit',
          'GET /v1/policy',
          'GET /v1/security/tokens/{network}/{tokenAddress}'
        ],
        note: 'State-changing operations are not exposed by this API. Use the local adapter for owner-present actions until an asynchronous, transaction-bound approval flow is deployed.'
      };
    }

    if (segments.length === 2 && segments[1] === 'wallets') {
      allowQuery(query, []);
      if (typeof adapter.wallets?.list !== 'function') throw new ApiError(501, 'Wallet listing is not configured');
      return adapter.wallets.list();
    }

    if (segments.length === 4 && segments[1] === 'wallets' && segments[3] === 'address') {
      allowQuery(query, ['network']);
      const walletName = validateWalletName(segments[2]);
      if (typeof adapter.wallets?.getAddress !== 'function') throw new ApiError(501, 'Wallet address lookup is not configured');
      const options = query.network ? { network: validateNetwork(query.network) } : {};
      return adapter.wallets.getAddress(walletName, options);
    }

    if (segments.length === 4 && segments[1] === 'balances') {
      allowQuery(query, ['network']);
      const chain = segments[2];
      const walletName = validateWalletName(segments[3]);
      const networkDefaults = { evm: 'base', solana: 'mainnet', sui: 'mainnet', bitcoin: 'mainnet' };
      if (!Object.prototype.hasOwnProperty.call(networkDefaults, chain)) throw new ApiError(404, 'Unknown balance resource');
      const network = validateNetwork(query.network, networkDefaults[chain]);
      let lookup;
      if (chain === 'evm') lookup = adapter.evm?.getBalance;
      else if (chain === 'solana') lookup = adapter.solana?.getBalance;
      else if (chain === 'sui') lookup = adapter.sui?.getBalance;
      else lookup = adapter.bitcoin?.getBalance;
      if (typeof lookup !== 'function') throw new ApiError(501, 'Balance lookup is not configured');
      if (chain === 'bitcoin') return lookup.call(adapter.bitcoin, walletName, network);
      if (chain === 'sui') return lookup.call(adapter.sui, walletName, network);
      if (chain === 'solana') return lookup.call(adapter.solana, walletName, network);
      return lookup.call(adapter.evm, walletName, network);
    }

    if (segments.length === 3 && segments[1] === 'portfolio') {
      allowQuery(query, ['network']);
      const walletName = validateWalletName(segments[2]);
      if (typeof adapter.portfolio?.getWallet !== 'function') throw new ApiError(501, 'Portfolio lookup is not configured');
      const options = query.network ? { network: validateNetwork(query.network) } : {};
      return adapter.portfolio.getWallet(walletName, options);
    }

    if (segments.length === 2 && segments[1] === 'audit') {
      allowQuery(query, ['walletName', 'network', 'type', 'limit']);
      if (typeof adapter.audit?.list !== 'function') throw new ApiError(501, 'Audit listing is not configured');
      const options = {};
      for (const key of ['walletName', 'network', 'type']) {
        if (query[key] !== undefined) {
          if (query[key].length < 1 || query[key].length > 128) throw new ApiError(400, 'Invalid audit filter');
          options[key] = query[key];
        }
      }
      if (query.limit !== undefined) {
        if (!/^[0-9]{1,3}$/.test(query.limit)) throw new ApiError(400, 'Invalid audit limit');
        options.limit = Number(query.limit);
        if (options.limit < 1 || options.limit > 500) throw new ApiError(400, 'Audit limit must be between 1 and 500');
      }
      return adapter.audit.list(options);
    }

    if (segments.length === 2 && segments[1] === 'policy') {
      allowQuery(query, []);
      if (typeof adapter.policy?.get !== 'function') throw new ApiError(501, 'Policy lookup is not configured');
      return adapter.policy.get();
    }

    if (segments.length === 5 && segments[1] === 'security' && segments[2] === 'tokens') {
      allowQuery(query, []);
      const network = validateNetwork(segments[3]);
      const tokenAddress = segments[4];
      if (!tokenAddress || tokenAddress.length > 128) throw new ApiError(400, 'Invalid token address');
      if (typeof adapter.security?.scanToken !== 'function') throw new ApiError(501, 'Token inspection is not configured');
      return adapter.security.scanToken(network, tokenAddress);
    }

    throw new ApiError(404, 'Resource not found');
  }

  const handler = async function handler(event = {}) {
    if (!isAuthorized(event)) {
      return response(401, { error: 'Unauthorized' }, { 'www-authenticate': 'Bearer' });
    }

    const method = getMethod(event);
    if (method !== 'GET') {
      return response(405, { error: 'Method not allowed' }, { allow: 'GET' });
    }

    if (typeof event.body === 'string' && event.body.length > 0) {
      return response(400, { error: 'Request bodies are not accepted' });
    }

    try {
      const segments = decodePathSegments(getPath(event));
      const query = parseQuery(event);
      const data = await executeRead(segments, query);
      assertSafeResponse(data);
      return response(200, { data });
    } catch (error) {
      if (error instanceof ApiError) return response(error.statusCode, { error: error.message });
      return response(500, { error: 'Internal server error' });
    }
  };
  return registerHandlerCredentials(handler, { read: bearerToken });
}
module.exports = { createAgentApiHandler };
