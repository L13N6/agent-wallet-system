'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const bitcoin = require('../bitcoin');
const solana = require('../solana');
const uniswap = require('../uniswap-swap');

test('Bitcoin network fee is reported without an Agent Wallet System fee cap', () => {
  assert.equal(bitcoin.getFeeLimitSats(1000000n), (1n << 64n) - 1n);
  assert.equal(bitcoin.getFeeLimitSats(1000000n, { maxFeeSats: 2000n }), (1n << 64n) - 1n);
});

test('Solana RPC genesis hash must match the requested cluster', async () => {
  const expected = solana.CLUSTER_GENESIS_HASHES.devnet;
  assert.equal(await solana.assertCluster({ getGenesisHash: async () => expected }, 'devnet'), expected);
  await assert.rejects(
    () => solana.assertCluster({ getGenesisHash: async () => solana.CLUSTER_GENESIS_HASHES.mainnet }, 'devnet'),
    /cluster mismatch/
  );
});

test('Uniswap router selection has no project allowlist gate', () => {
  assert.equal(uniswap.assertTrustedRouter('base', '0x4752ba5DBc23f44D87826276Bf6Fd6b1C372aD24'), true);
  assert.equal(uniswap.assertTrustedRouter('ethereum', '0x4752ba5DBc23f44D87826276Bf6Fd6b1C372aD24'), true);
  assert.equal(uniswap.assertTrustedRouter('ethereum', '0x0000000000000000000000000000000000000001'), true);
});

test('LI.FI transaction value must exactly match native input and be zero for ERC-20 input', () => {
  const lifi = require('../lifi');
  assert.equal(lifi.validateNativeValue(lifi.NATIVE_TOKEN, 100n, 100n), 100n);
  assert.equal(lifi.validateNativeValue('0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE', 250n, '250'), 250n);
  assert.equal(lifi.validateNativeValue('0x0000000000000000000000000000000000000001', 100n, 0n), 0n);
  assert.throws(() => lifi.validateNativeValue(lifi.NATIVE_TOKEN, 100n, 99n), /does not match/);
  assert.throws(() => lifi.validateNativeValue('0x0000000000000000000000000000000000000001', 100n, 1n), /unexpectedly includes/);
  assert.throws(() => lifi.validateNativeValue(lifi.NATIVE_TOKEN, 100n, -1n), /cannot be negative/);
});

test('LI.FI network context resolves source and destination network keys', () => {
  const lifi = require('../lifi');
  const context = lifi.getLifiNetworkContext('ethereum-sepolia', 'base');
  assert.equal(context.sourceNetwork, 'ethereum-sepolia');
  assert.equal(context.destinationNetwork, 'base');
  assert.equal(context.fromConfig.chainId, 11155111n);
  assert.equal(context.toConfig.chainId, 8453n);
  assert.throws(() => lifi.getLifiNetworkContext('not-a-network', 'base'), /Unsupported EVM network/);
});

test('LI.FI transaction target only requires a valid address format', () => {
  const lifi = require('../lifi');
  assert.equal(lifi.assertTrustedLifiTarget('ethereum', '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE'), true);
  assert.equal(lifi.assertTrustedLifiTarget('avalanche-fuji', '0x0000000000000000000000000000000000000001'), true);
  assert.throws(() => lifi.assertTrustedLifiTarget('ethereum', 'not-an-address'), /invalid/i);
});

test('LI.FI approval spender has no project allowlist gate', () => {
  const lifi = require('../lifi');
  assert.equal(lifi.assertTrustedApprovalSpender('ethereum', '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE'), true);
  assert.equal(lifi.assertTrustedApprovalSpender('ethereum', lifi.UNISWAP_PERMIT2_SPENDER), true);
  assert.equal(lifi.assertTrustedApprovalSpender('ethereum', '0x0000000000000000000000000000000000000001'), true);
  assert.throws(() => lifi.assertTrustedApprovalSpender('ethereum', 'not-an-address'), /invalid/i);
});

test('LI.FI and Uniswap refresh any pre-existing non-zero allowance', () => {
  const lifi = require('../lifi');
  assert.equal(lifi.shouldRefreshAllowance(0n), false);
  assert.equal(lifi.shouldRefreshAllowance(1n), true);
  assert.equal(lifi.shouldRefreshAllowance(1000n), true);
  assert.equal(uniswap.shouldRefreshAllowance(0n), false);
  assert.equal(uniswap.shouldRefreshAllowance(1n), true);
  assert.equal(uniswap.shouldRefreshAllowance(1000n), true);
});

test('Uniswap approval cleanup is a no-op when the allowance is already zero', async () => {
  const result = await uniswap.revokeRouterAllowance({
    inputToken: { allowance: async () => 0n },
    provider: {},
    wallet: { address: '0x0000000000000000000000000000000000000001' },
    walletName: 'test-wallet',
    network: 'base',
    asset: 'TEST',
    chosenRouter: '0x0000000000000000000000000000000000000002'
  });
  assert.deepEqual(result, { revoked: false, alreadyZero: true });
});

test('Uniswap confirmation adapter passes prompt in the documented field', async () => {
  let received;
  await uniswap.confirm({
    confirm: async (payload) => { received = payload; return true; }
  }, 'SWAP', 'Review swap prompt', { amount: '1' });
  assert.equal(received.prompt, 'Review swap prompt');
  assert.equal(received.message, undefined);
});
