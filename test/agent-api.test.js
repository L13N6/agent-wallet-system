'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgentApiHandler } = require('../agent-api');

const TOKEN = 'test-token-that-is-long-enough-for-api-authentication-2026';
const calls = [];

function createAdapter(overrides = {}) {
  return {
    wallets: {
      list: async () => [{ name: 'main', chain: 'evm' }],
      getAddress: async (name, options) => ({ walletName: name, address: '0xabc', ...options }),
      ...overrides.wallets
    },
    evm: {
      getBalance: async (name, network) => {
        calls.push(['evm.getBalance', name, network]);
        return { walletName: name, network, balance: '1.25' };
      }
    },
    solana: {
      getBalance: async (name, network) => ({ walletName: name, network, balance: '2' })
    },
    sui: {
      getBalance: async (name, network) => ({ walletName: name, network, balance: '3' })
    },
    bitcoin: {
      getBalance: async (name, network) => ({ walletName: name, network, balance: '4' })
    },
    portfolio: {
      getWallet: async (name, options) => ({ walletName: name, ...options, assets: [] })
    },
    audit: { list: async (options) => [{ options }] },
    policy: { get: () => ({ version: 1, default: {}, wallets: {} }) },
    security: { scanToken: async (network, address) => ({ network, address, risk: 'unknown' }) }
  };
}

function request(path, options = {}) {
  return {
    version: '2.0',
    rawPath: path,
    rawQueryString: options.query || '',
    requestContext: { http: { method: options.method || 'GET' } },
    headers: options.headers || { authorization: 'Bearer ' + TOKEN },
    ...(options.body === undefined ? {} : { body: options.body })
  };
}

test('cloud API requires a strong bearer token at construction', () => {
  assert.throws(() => createAgentApiHandler({ adapter: createAdapter(), bearerToken: 'short' }), /32 UTF-8 bytes/);
  assert.throws(() => createAgentApiHandler({ bearerToken: TOKEN }), /adapter/);
});

test('cloud API rejects missing and invalid bearer tokens', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  const missing = await handler(request('/v1/wallets', { headers: {} }));
  const invalid = await handler(request('/v1/wallets', { headers: { authorization: 'Bearer wrong-token' } }));
  assert.equal(missing.statusCode, 401);
  assert.equal(invalid.statusCode, 401);
  assert.match(missing.headers['www-authenticate'], /Bearer/);
});

test('cloud API exposes an authenticated read-only capability manifest', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  const result = await handler(request('/v1/capabilities'));
  const body = JSON.parse(result.body);
  assert.equal(result.statusCode, 200);
  assert.equal(body.data.access, 'read-only');
  assert.equal(body.data.writeOperationsEnabled, false);
  assert.ok(body.data.endpoints.includes('GET /v1/wallets'));
});

test('cloud API lists wallets without returning credentials', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  const result = await handler(request('/v1/wallets'));
  assert.deepEqual(JSON.parse(result.body).data, [{ name: 'main', chain: 'evm' }]);
  assert.equal(result.headers['cache-control'], 'no-store, max-age=0');
});

test('cloud API validates wallet names and returns public addresses', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  const good = await handler(request('/v1/wallets/main/address', { query: 'network=base' }));
  const bad = await handler(request('/v1/wallets/%2Fetc%2Fpasswd/address'));
  assert.equal(good.statusCode, 200);
  assert.equal(JSON.parse(good.body).data.address, '0xabc');
  assert.equal(bad.statusCode, 400);
});

test('cloud API dispatches EVM balance reads with the requested network', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  const result = await handler(request('/v1/balances/evm/main', { query: 'network=ethereum-sepolia' }));
  assert.equal(result.statusCode, 200);
  assert.deepEqual(calls.at(-1), ['evm.getBalance', 'main', 'ethereum-sepolia']);
});

test('cloud API supports Solana, Sui and Bitcoin balance reads', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  for (const [chain, amount] of [['solana', '2'], ['sui', '3'], ['bitcoin', '4']]) {
    const result = await handler(request('/v1/balances/' + chain + '/main'));
    assert.equal(result.statusCode, 200);
    assert.equal(JSON.parse(result.body).data.balance, amount);
  }
});

test('cloud API supports portfolio, audit, policy and token inspection reads', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  assert.equal((await handler(request('/v1/portfolio/main', { query: 'network=base' }))).statusCode, 200);
  assert.equal((await handler(request('/v1/audit', { query: 'walletName=main&limit=25' }))).statusCode, 200);
  assert.equal((await handler(request('/v1/policy'))).statusCode, 200);
  assert.equal((await handler(request('/v1/security/tokens/ethereum/0x123'))).statusCode, 200);
});

test('cloud API rejects ambiguous or unsupported query parameters', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  assert.equal((await handler(request('/v1/wallets', { query: 'network=base' }))).statusCode, 400);
  assert.equal((await handler(request('/v1/wallets/main/address', { query: 'network=base&network=ethereum' }))).statusCode, 400);
  assert.equal((await handler(request('/v1/audit', { query: 'limit=501' }))).statusCode, 400);
  assert.equal((await handler(request('/v1/audit', { query: 'limit=abc' }))).statusCode, 400);
});

test('cloud API is read-only and rejects state-changing HTTP methods and request bodies', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  assert.equal((await handler(request('/v1/wallets', { method: 'POST' }))).statusCode, 405);
  assert.equal((await handler(request('/v1/wallets', { body: '{"transaction":"send"}' }))).statusCode, 400);
});

test('cloud API fails closed if a read operation returns secret-bearing fields', async () => {
  const adapter = createAdapter({ wallets: { list: async () => [{ name: 'main', privateKey: 'never-return-this' }] } });
  const handler = createAgentApiHandler({ adapter, bearerToken: TOKEN });
  const result = await handler(request('/v1/wallets'));
  assert.equal(result.statusCode, 500);
  assert.doesNotMatch(result.body, /never-return-this/);
  assert.doesNotMatch(result.body, /privateKey/i);
});

test('cloud API rejects unknown resources and unsupported chain families', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  assert.equal((await handler(request('/v1/unknown'))).statusCode, 404);
  assert.equal((await handler(request('/v1/balances/dogecoin/main'))).statusCode, 404);
});

test('cloud API supports API Gateway v1 request event shape', async () => {
  const handler = createAgentApiHandler({ adapter: createAdapter(), bearerToken: TOKEN });
  const result = await handler({
    httpMethod: 'GET',
    path: '/v1/policy',
    headers: { Authorization: 'Bearer ' + TOKEN },
    queryStringParameters: null
  });
  assert.equal(result.statusCode, 200);
});


test('cloud API rejects paths outside /v1 and non-canonical slash paths', async () => {
 const handler=createAgentApiHandler({adapter:createAdapter(),bearerToken:TOKEN});
 assert.equal((await handler(request('/anything/wallets'))).statusCode,404);
 assert.equal((await handler(request('/v1//wallets'))).statusCode,404);
 assert.equal((await handler(request('/v1/wallets/'))).statusCode,404);
});
test('cloud API fails closed for API-key and passphrase aliases in adapter responses', async () => {
 for(const field of ['apiKey','provider_api_key','passphrase','walletCredentials']){
  const adapter=createAdapter({wallets:{list:async()=>[{name:'main',[field]:'never-return-this-secret'}]}});
  const handler=createAgentApiHandler({adapter,bearerToken:TOKEN});
  const result=await handler(request('/v1/wallets'));
  assert.equal(result.statusCode,500,field);
  assert.doesNotMatch(result.body,/never-return-this-secret/);
 }
});
