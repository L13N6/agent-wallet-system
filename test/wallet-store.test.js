'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const skillRoot = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(skillRoot, 'test-wallet-data-'));
process.env.AGENT_WALLET_STORE = path.join(temp, 'wallets.enc');
const store = require('../wallet-store');
const walletManager = require('../wallet-manager');

function legacyEncrypt(data, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return JSON.stringify({ salt: salt.toString('hex'), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: encrypted.toString('hex') });
}

test('encrypted store saves and loads a wallet', () => {
  const password = 'test-password';
  store.saveWallet('test-evm', 'evm', '0x' + 'a'.repeat(64), 'test phrase', password);
  const wallet = store.loadWallet('test-evm', password);
  assert.equal(wallet.chain, 'evm');
  assert.equal(wallet.mnemonic, 'test phrase');
  assert.equal(store.listWallets(password)[0].name, 'test-evm');
});

test('wrong password fails authentication', () => {
  assert.throws(() => store.loadWallet('test-evm', 'incorrect-password'));
});

test('wallet name replacement is available to the wallet manager', () => {
  store.saveWallet('test-evm', 'evm', '0x' + 'b'.repeat(64), null, 'test-password');
  assert.equal(store.loadWallet('test-evm', 'test-password').privateKey, '0x' + 'b'.repeat(64));
});

test('invalid names remain invalid and a supplied password is accepted', () => {
  assert.throws(() => store.saveWallet('../escape', 'evm', '0x' + 'c'.repeat(64), null, 'test-password'));
  assert.equal(typeof store.encrypt({ test: true }, 'x'), 'string');
});

test('legacy wallet-store format remains readable and migrates on next save', () => {
  const legacy = { old: { chain: 'evm', privateKey: '0x' + 'd'.repeat(64), mnemonic: 'legacy phrase' } };
  fs.writeFileSync(store.STORE_PATH, legacyEncrypt(legacy, 'test-password'), { mode: 0o600 });
  assert.equal(store.loadWallet('old', 'test-password').mnemonic, 'legacy phrase');
  store.saveWallet('new-wallet', 'evm', '0x' + 'e'.repeat(64), null, 'test-password');
  const envelope = JSON.parse(fs.readFileSync(store.STORE_PATH, 'utf8'));
  assert.equal(envelope.version, 2);
  assert.equal(store.loadWallet('old', 'test-password').chain, 'evm');
});

test('wallet metadata is persisted and wallet deletion is explicit', () => {
  const password = 'test-password';
  store.saveWallet('meta-wallet', 'bitcoin', 'f'.repeat(64), null, password, { network: 'testnet', derivationPath: 'bip84-test' });
  const item = store.listWallets(password).find((wallet) => wallet.name === 'meta-wallet');
  assert.equal(item.network, 'testnet');
  assert.equal(item.derivationPath, 'bip84-test');
  assert.equal(store.deleteWallet('meta-wallet', password), true);
  assert.throws(() => store.loadWallet('meta-wallet', password), /not found/);
});

test('wallet store test data stays inside the custom skill workspace', () => {
  assert.equal(store.STORE_PATH, path.resolve(process.env.AGENT_WALLET_STORE));
  const relative = path.relative(skillRoot, store.STORE_PATH);
  assert.ok(relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
});

test('store file is owner-readable on POSIX', () => {
  if (process.platform !== 'win32') assert.equal(fs.statSync(store.STORE_PATH).mode & 0o077, 0);
});

test('owner recovery export returns a stored BIP39 phrase without changing the encrypted wallet', () => {
  const password = 'test-password';
  store.saveWallet('recovery-evm-phrase', 'evm', '0x' + 'a'.repeat(64), 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu', password);
  const before = fs.readFileSync(store.STORE_PATH, 'utf8');
  const result = walletManager.exportRecoveryMaterial('recovery-evm-phrase', password);
  const after = fs.readFileSync(store.STORE_PATH, 'utf8');
  assert.equal(result.walletName, 'recovery-evm-phrase');
  assert.equal(result.materialType, 'bip39-mnemonic');
  assert.equal(result.recoveryMaterial, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu');
  assert.equal(after, before);
});

test('owner recovery export returns chain-specific key formats', () => {
  const password = 'test-password';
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

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
