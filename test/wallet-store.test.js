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
