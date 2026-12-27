'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const bitcoin = require('../bitcoin');
const solana = require('../solana');
const uniswap = require('../uniswap-swap');

test('Bitcoin fee limit is capped by both absolute and proportional defaults', () => {
  assert.equal(bitcoin.getFeeLimitSats(1000000n), 50000n);
  assert.equal(bitcoin.getFeeLimitSats(100000n), 10000n);
  assert.equal(bitcoin.getFeeLimitSats(1000000n, { maxFeeSats: 2000n }), 2000n);
  assert.throws(() => bitcoin.getFeeLimitSats(100000n, { maxFeePercentBps: 10001 }), /between 1 and 10000/);
});

test('Solana RPC genesis hash must match the requested cluster', async () => {
  const expected = solana.CLUSTER_GENESIS_HASHES.devnet;
  assert.equal(await solana.assertCluster({ getGenesisHash: async () => expected }, 'devnet'), expected);
  await assert.rejects(
    () => solana.assertCluster({ getGenesisHash: async () => solana.CLUSTER_GENESIS_HASHES.mainnet }, 'devnet'),
    /cluster mismatch/
  );
});

test('Uniswap router must be explicitly trusted', () => {
  const original = process.env.AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS;
  delete process.env.AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS;
  assert.equal(uniswap.assertTrustedRouter('base', '0x4752ba5DBc23f44D87826276Bf6Fd6b1C372aD24'), true);
  assert.throws(
    () => uniswap.assertTrustedRouter('ethereum', '0x4752ba5DBc23f44D87826276Bf6Fd6b1C372aD24'),
    /trusted Uniswap router allowlist/
  );
  process.env.AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS = JSON.stringify({
    ethereum: ['0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24']
  });
  assert.equal(uniswap.assertTrustedRouter('ethereum', '0x4752ba5DBc23f44D87826276Bf6Fd6b1C372aD24'), true);
  if (original === undefined) delete process.env.AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS;
  else process.env.AGENT_WALLET_TRUSTED_UNISWAP_ROUTERS = original;
});

test('Uniswap confirmation adapter passes prompt in the documented field', async () => {
  let received;
  await uniswap.confirm({
    confirm: async (payload) => { received = payload; return true; }
  }, 'SWAP', 'Review swap prompt', { amount: '1' });
  assert.equal(received.prompt, 'Review swap prompt');
  assert.equal(received.message, undefined);
});
