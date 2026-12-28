'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallet-test-'));
process.env.AGENT_WALLET_STORE = path.join(temp, 'wallets.enc');
const store = require('../wallet-store');
const walletManager = require('../wallet-manager');

function legacyEncrypt(data, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return JSON.stringify({
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    data: encrypted.toString('hex')
  });
}

test('encrypted store saves and loads a wallet', () => {
  const password = 'this-is-a-test-password';
  store.saveWallet('test-evm', 'evm', '0x' + 'a'.repeat(64), 'test phrase', password);
  const wallet = store.loadWallet('test-evm', password);
  assert.equal(wallet.chain, 'evm');
  assert.equal(wallet.mnemonic, 'test phrase');
  assert.equal(store.listWallets(password)[0].name, 'test-evm');
});

test('wrong password fails authentication', () => {
  assert.throws(() => store.loadWallet('test-evm', 'incorrect-password'));
});

test('existing wallet names are never overwritten', () => {
  assert.throws(() => store.saveWallet('test-evm', 'evm', '0x' + 'b'.repeat(64), null, 'this-is-a-test-password'));
});

test('invalid names and short save passwords are rejected', () => {
  assert.throws(() => store.saveWallet('../escape', 'evm', '0x' + 'c'.repeat(64), null, 'this-is-a-test-password'));
  assert.throws(() => store.saveWallet('short-pass', 'evm', '0x' + 'c'.repeat(64), null, 'weak'));
});

test('legacy wallet-store format remains readable and migrates on next save', () => {
  const legacy = { old: { chain: 'evm', privateKey: '0x' + 'd'.repeat(64), mnemonic: 'legacy phrase' } };
  fs.writeFileSync(store.STORE_PATH, legacyEncrypt(legacy, 'legacy-password'), { mode: 0o600 });
  assert.equal(store.loadWallet('old', 'legacy-password').mnemonic, 'legacy phrase');
  store.saveWallet('new-wallet', 'evm', '0x' + 'e'.repeat(64), null, 'legacy-password');
  const envelope = JSON.parse(fs.readFileSync(store.STORE_PATH, 'utf8'));
  assert.equal(envelope.version, 2);
  assert.equal(store.loadWallet('old', 'legacy-password').chain, 'evm');
});

test('wallet metadata is persisted and wallet deletion is explicit', () => {
  const password = 'legacy-password';
  store.saveWallet('meta-wallet', 'bitcoin', 'f'.repeat(64), null, password, { network: 'testnet', derivationPath: 'bip84-test' });
  const item = store.listWallets(password).find((wallet) => wallet.name === 'meta-wallet');
  assert.equal(item.network, 'testnet');
  assert.equal(item.derivationPath, 'bip84-test');
  assert.equal(store.deleteWallet('meta-wallet', password), true);
  assert.throws(() => store.loadWallet('meta-wallet', password), /not found/);
});

test('custom wallet path refuses shared parent directories without changing their mode', () => {
  if (process.platform === 'win32') return;
  const { execFileSync } = require('node:child_process');
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-wallet-shared-parent-'));
  fs.chmodSync(shared, 0o755);
  const script = `
    const store = require(process.cwd() + '/wallet-store');
    try {
      store.saveWallet('refuse-shared-dir', 'evm', '0x' + 'f'.repeat(64), null, 'this-is-a-test-password');
      process.stdout.write('unexpected-success');
    } catch (error) {
      process.stdout.write(error.message);
    }
  `;
  try {
    const output = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, AGENT_WALLET_STORE: path.join(shared, 'wallets.enc') },
      encoding: 'utf8'
    });
    assert.match(output, /owner-only permissions/);
    assert.equal(fs.statSync(shared).mode & 0o777, 0o755);
  } finally {
    fs.rmSync(shared, { recursive: true, force: true });
  }
});

test('store file is private on POSIX', () => {
  if (process.platform !== 'win32') {
    const mode = fs.statSync(store.STORE_PATH).mode & 0o777;
    assert.equal(mode, 0o600);
  }
});

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));


test('owner recovery export returns a stored BIP39 phrase without changing the encrypted wallet', () => {
  const password = 'recovery-export-test-password';
  store.saveWallet('recovery-evm-phrase', 'evm', '0x' + 'a'.repeat(64), 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu', password);
  const before = fs.readFileSync(store.STORE_PATH, 'utf8');
  const result = walletManager.exportRecoveryMaterial('recovery-evm-phrase', password);
  const after = fs.readFileSync(store.STORE_PATH, 'utf8');
  assert.equal(result.walletName, 'recovery-evm-phrase');
  assert.equal(result.chain, 'evm');
  assert.equal(result.materialType, 'bip39-mnemonic');
  assert.equal(result.recoveryMaterial, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu');
  assert.equal(after, before);
});

test('owner recovery export falls back to correct chain-specific key formats when no phrase is stored', () => {
  const password = 'recovery-export-test-password';
  store.saveWallet('recovery-evm-key', 'evm', '0x' + 'b'.repeat(64), null, password);
  const evm = walletManager.exportRecoveryMaterial('recovery-evm-key', password);
  assert.equal(evm.materialType, 'evm-private-key-hex');
  assert.equal(evm.recoveryMaterial, '0x' + 'b'.repeat(64));

  const bs58 = require('bs58');
  const encode = bs58.encode || bs58.default.encode;
  const decode = bs58.decode || bs58.default.decode;
  const secret = Uint8Array.from({ length: 64 }, (_, index) => index);
  store.saveWallet('recovery-solana-key', 'solana', JSON.stringify(Array.from(secret)), null, password);
  const solana = walletManager.exportRecoveryMaterial('recovery-solana-key', password);
  assert.equal(solana.materialType, 'solana-secret-key-base58');
  assert.deepEqual(decode(solana.recoveryMaterial), secret);
  assert.equal(encode(secret), solana.recoveryMaterial);

  store.saveWallet('recovery-sui-key', 'sui', 'suiprivkey1' + 'x'.repeat(60), null, password);
  const sui = walletManager.exportRecoveryMaterial('recovery-sui-key', password);
  assert.equal(sui.materialType, 'sui-private-key-bech32');
  assert.equal(sui.recoveryMaterial, 'suiprivkey1' + 'x'.repeat(60));
});

test('Bitcoin recovery export prefers its stored BIP39 phrase over the derived private key', () => {
  const password = 'recovery-export-test-password';
  store.saveWallet('recovery-bitcoin-phrase', 'bitcoin', 'c'.repeat(64), 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu', password, {
    network: 'testnet',
    derivationPath: "m/84'/1'/0'/0/0"
  });
  const result = walletManager.exportRecoveryMaterial('recovery-bitcoin-phrase', password);
  assert.equal(result.materialType, 'bip39-mnemonic');
  assert.equal(result.recoveryMaterial, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu');
});
