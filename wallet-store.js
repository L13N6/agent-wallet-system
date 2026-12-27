'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { Writable } = require('stream');

const STORE_PATH = path.resolve(
  process.env.AGENT_WALLET_STORE ||
  path.join(os.homedir(), '.agent-wallet-system', 'wallets.enc')
);
const STORE_DIR = path.dirname(STORE_PATH);
const FORMAT_VERSION = 2;
const SCRYPT = { N: 131072, r: 8, p: 1 };
const AAD = Buffer.from('agent-wallet-store:v2', 'utf8');

function validateName(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(name)) {
    throw new Error('Wallet name must be 1-64 characters: letters, digits, dot, underscore or hyphen');
  }
}

function validatePassword(password, forSave = false) {
  if (typeof password !== 'string' || password.length === 0) throw new Error('A wallet-store password is required');
  if (forSave && password.length < 12) throw new Error('Password must contain at least 12 characters');
}

function encrypt(data, password) {
  validatePassword(password, true);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32, { ...SCRYPT, maxmem: 256 * 1024 * 1024 });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return JSON.stringify({
    version: FORMAT_VERSION,
    kdf: { name: 'scrypt', ...SCRYPT, salt: salt.toString('hex') },
    cipher: { name: 'aes-256-gcm', iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: ciphertext.toString('hex') }
  });
}

function decrypt(encryptedText, password) {
  validatePassword(password);
  const envelope = JSON.parse(encryptedText);

  if (!envelope.version && envelope.salt && envelope.iv && envelope.tag && envelope.data) {
    const key = crypto.scryptSync(password, Buffer.from(envelope.salt, 'hex'), 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    const clear = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'hex')), decipher.final()]);
    return JSON.parse(clear.toString('utf8'));
  }

  if (envelope.version !== FORMAT_VERSION || envelope.kdf?.name !== 'scrypt' || envelope.cipher?.name !== 'aes-256-gcm') {
    throw new Error('Unsupported wallet-store format');
  }
  const params = { N: envelope.kdf.N, r: envelope.kdf.r, p: envelope.kdf.p };
  if (!Number.isInteger(params.N) || params.N < 16384 || params.N > 262144 ||
      !Number.isInteger(params.r) || params.r < 1 || params.r > 16 ||
      !Number.isInteger(params.p) || params.p < 1 || params.p > 4) {
    throw new Error('Invalid wallet-store KDF parameters');
  }
  const key = crypto.scryptSync(password, Buffer.from(envelope.kdf.salt, 'hex'), 32, { ...params, maxmem: 256 * 1024 * 1024 });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.cipher.iv, 'hex'));
  decipher.setAAD(AAD);
  decipher.setAuthTag(Buffer.from(envelope.cipher.tag, 'hex'));
  const clear = Buffer.concat([decipher.update(Buffer.from(envelope.cipher.data, 'hex')), decipher.final()]);
  return JSON.parse(clear.toString('utf8'));
}

function ensureSecureDirectory() {
  const created = fs.mkdirSync(STORE_DIR, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(STORE_DIR);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Wallet store directory must be a real directory, not a symlink');
  if (process.platform !== 'win32') {
    if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) {
      throw new Error('Wallet store directory must be owned by the current user');
    }
    if ((stat.mode & 0o1000) !== 0) {
      throw new Error('Wallet store directory must not be a shared or sticky directory');
    }
    const mode = stat.mode & 0o777;
    if (mode !== 0o700) {
      const createdPath = typeof created === 'string' ? path.resolve(created) : null;
      if (createdPath === path.resolve(STORE_DIR)) {
        fs.chmodSync(STORE_DIR, 0o700);
      } else {
        throw new Error('Wallet store directory must already have owner-only permissions (0700); refusing to change an existing parent directory');
      }
    }
  }
}

function readStoreText() {
  const noFollow = process.platform === 'win32' ? 0 : (fs.constants.O_NOFOLLOW || 0);
  const fd = fs.openSync(STORE_PATH, fs.constants.O_RDONLY | noFollow);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Wallet store path must be a regular file');
    if (process.platform !== 'win32') {
      if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new Error('Wallet store is not owned by the current user');
      if ((stat.mode & 0o077) !== 0) fs.fchmodSync(fd, 0o600);
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function storeExists() {
  try {
    const stat = fs.lstatSync(STORE_PATH);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Wallet store path must be a regular file, not a symlink');
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function acquireLock() {
  const lockPath = STORE_PATH + '.lock';
  try {
    const fd = fs.openSync(lockPath, 'wx', 0o600);
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    fs.fsyncSync(fd);
    return { fd, lockPath };
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      let alive = true;
      try { process.kill(lock.pid, 0); } catch (probeError) { alive = probeError.code === 'EPERM'; }
      if (!alive && Date.now() - Number(lock.createdAt || 0) > 1000) {
        fs.unlinkSync(lockPath);
        const fd = fs.openSync(lockPath, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
        fs.fsyncSync(fd);
        return { fd, lockPath };
      }
    } catch (_) {}
    throw new Error('Wallet store is busy in another process; retry shortly');
  }
}

function releaseLock(lock) {
  try { fs.closeSync(lock.fd); } catch (_) {}
  try { fs.unlinkSync(lock.lockPath); } catch (_) {}
}

function atomicWrite(text) {
  const tempPath = STORE_PATH + '.' + process.pid + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
  let fd;
  try {
    fd = fs.openSync(tempPath, 'wx', 0o600);
    fs.writeFileSync(fd, text, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tempPath, STORE_PATH);
    if (process.platform !== 'win32') fs.chmodSync(STORE_PATH, 0o600);
    try {
      const dirFd = fs.openSync(STORE_DIR, 'r');
      fs.fsyncSync(dirFd);
      fs.closeSync(dirFd);
    } catch (_) {}
  } catch (error) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
    try { fs.unlinkSync(tempPath); } catch (_) {}
    throw error;
  }
}

function readWallets(password) {
  if (!storeExists()) return {};
  const wallets = decrypt(readStoreText(), password);
  if (!wallets || typeof wallets !== 'object' || Array.isArray(wallets)) throw new Error('Invalid wallet-store payload');
  return wallets;
}

function saveWallet(name, chain, privateKey, mnemonic, password, metadata = {}) {
  validateName(name);
  validatePassword(password, true);
  if (typeof chain !== 'string' || !/^[a-z0-9-]{2,24}$/i.test(chain)) throw new Error('Invalid wallet chain');
  if (typeof privateKey !== 'string' || privateKey.length < 16) throw new Error('Invalid private key material');

  ensureSecureDirectory();
  const lock = acquireLock();
  try {
    const wallets = readWallets(password);
    if (Object.prototype.hasOwnProperty.call(wallets, name)) throw new Error("Wallet '" + name + "' already exists; refusing to overwrite");
    wallets[name] = {
      chain,
      privateKey,
      ...(typeof mnemonic === 'string' && mnemonic ? { mnemonic } : {}),
      ...(typeof metadata.network === 'string' ? { network: metadata.network } : {}),
      ...(typeof metadata.derivationPath === 'string' ? { derivationPath: metadata.derivationPath } : {}),
      createdAt: new Date().toISOString()
    };
    atomicWrite(encrypt(wallets, password));
  } finally {
    releaseLock(lock);
  }
}

function loadWallet(name, password) {
  validateName(name);
  const wallets = readWallets(password);
  if (!Object.prototype.hasOwnProperty.call(wallets, name)) throw new Error("Wallet '" + name + "' not found");
  const wallet = wallets[name];
  if (!wallet || typeof wallet.privateKey !== 'string') throw new Error('Wallet entry is corrupt');
  return wallet;
}

function listWallets(password) {
  const wallets = readWallets(password);
  return Object.keys(wallets).sort().map((name) => ({
    name,
    chain: wallets[name].chain,
    network: wallets[name].network || null,
    derivationPath: wallets[name].derivationPath || null,
    createdAt: wallets[name].createdAt
  }));
}

function deleteWallet(name, password) {
  validateName(name);
  validatePassword(password);
  ensureSecureDirectory();
  const lock = acquireLock();
  try {
    const wallets = readWallets(password);
    if (!Object.prototype.hasOwnProperty.call(wallets, name)) throw new Error(`Wallet '${name}' not found`);
    delete wallets[name];
    atomicWrite(encrypt(wallets, password));
    return true;
  } finally { releaseLock(lock); }
}

function ask(question, hidden = false) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Run this command directly in an interactive terminal');
  return new Promise((resolve, reject) => {
    let muted = false;
    const output = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) process.stdout.write(chunk, encoding);
        callback();
      }
    });
    const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
    rl.once('SIGINT', () => {
      rl.close();
      reject(new Error('Input cancelled'));
    });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer.trim());
    });
    muted = hidden;
  });
}

module.exports = { STORE_PATH, saveWallet, loadWallet, listWallets, deleteWallet, ask, encrypt, decrypt };
