'use strict';

const { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } = require('@solana/web3.js');
const tokenProgram = require('@solana-program/token');
const bs58 = require('bs58');
const { loadWallet, ask } = require('./wallet-store');
const { parseUnitsExact } = require('./lib/amounts');
const { assertTransferAllowed, claimSpendReservationForBroadcast, recordAudit } = require('./guardrails');

const RPC = Object.freeze({
  mainnet: process.env.SOLANA_MAINNET_RPC_URL || 'https://api.mainnet-beta.solana.com',
  devnet: process.env.SOLANA_DEVNET_RPC_URL || 'https://api.devnet.solana.com',
  testnet: process.env.SOLANA_TESTNET_RPC_URL || 'https://api.testnet.solana.com'
});

const CLUSTER_GENESIS_HASHES = Object.freeze({
  mainnet: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
  devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  testnet: '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY'
});

function getConnection(network = 'mainnet', rpcUrl) {
  if (!RPC[network] && !rpcUrl) throw new Error("Unknown Solana network '" + network + "'");
  return new Connection(rpcUrl || RPC[network], 'confirmed');
}

async function assertCluster(connection, network) {
  const expected = CLUSTER_GENESIS_HASHES[network];
  if (!expected) throw new Error("Unknown Solana cluster '" + network + "'");
  const actual = await connection.getGenesisHash();
  if (actual !== expected) {
    throw new Error("Solana RPC cluster mismatch: expected " + network + " genesis hash " + expected + " but received " + actual);
  }
  return actual;
}

async function getKeypair(walletName, password) {
  const data = loadWallet(walletName, password);
  if (data.chain && data.chain !== 'solana') throw new Error("Wallet '" + walletName + "' is not a Solana wallet");
  let secret;
  if (data.privateKey.startsWith('[')) {
    secret = Uint8Array.from(JSON.parse(data.privateKey));
  } else {
    const decode = bs58.decode || (bs58.default && bs58.default.decode);
    if (typeof decode !== 'function') throw new Error('Could not load base58 decoder');
    secret = decode(data.privateKey);
  }
  if (secret.length !== 64) throw new Error('Invalid Solana secret-key length');
  return await Keypair.fromSecretKey(secret);
}

function formatUnits(value, decimals) {
  const amount = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const fraction = (amount % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? whole.toString() + '.' + fraction : whole.toString();
}

async function getBalance(walletName, password, network = 'mainnet') {
  const connection = getConnection(network);
  await assertCluster(connection, network);
  const keypair = await getKeypair(walletName, password);
  const lamports = await connection.getBalance(keypair.publicKey, 'confirmed');
  return { address: keypair.publicKey.toBase58(), network, balance: formatUnits(lamports, 9), symbol: 'SOL' };
}

async function simulate(connection, tx, keypair) {
  const latest = await connection.getLatestBlockhash('confirmed');
  tx.feePayer = keypair.publicKey;
  tx.recentBlockhash = latest.blockhash;
  // In web3.js v3, the legacy Transaction overload accepts signers as arg 2,
  // not the RPC config object used by VersionedTransaction simulation.
  const result = await connection.simulateTransaction(tx);
  if (result.value.err) {
    const details = JSON.stringify(result.value.err, (_, value) => typeof value === 'bigint' ? value.toString() : value);
    throw new Error('Transaction simulation failed: ' + details + (result.value.logs?.length ? '\n' + result.value.logs.join('\n') : ''));
  }
  return result.value;
}

async function feeForTransaction(connection, tx) {
  const fee = await connection.getFeeForMessage(tx.compileMessage(), 'confirmed');
  if (fee.value === null) throw new Error('Unable to estimate Solana transaction fee');
  return BigInt(fee.value);
}

async function requireConfirmation(options, phrase, prompt, details = {}) {
  if (typeof options.confirm === 'function') {
    if (await options.confirm({ phrase, prompt, details }) !== true) throw new Error('Transaction cancelled');
    return;
  }
  if (await ask(prompt + ' Type "' + phrase + '" to continue: ') !== phrase) throw new Error('Transaction cancelled');
}

async function transfer(walletName, password, toAddress, amount, network = 'mainnet', options = {}) {
  const connection = getConnection(network, options.rpcUrl);
  await assertCluster(connection, network);
  const keypair = await getKeypair(walletName, password);
  const recipient = new PublicKey(toAddress);
  const lamports = parseUnitsExact(amount, 9);
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: recipient, lamports }));

  await simulate(connection, tx, keypair);
  const fee = await feeForTransaction(connection, tx);
  const balance = BigInt(await connection.getBalance(keypair.publicKey, 'confirmed'));
  if (balance < lamports + fee) throw new Error('Insufficient SOL balance for amount and network fee');

  console.log('Network: ' + network);
  console.log('From: ' + keypair.publicKey.toBase58());
  console.log('To: ' + recipient.toBase58());
  const policyResult = await assertTransferAllowed({ walletName, network: `solana-${network}`, asset: 'SOL', amount: String(amount), to: recipient.toBase58(), operation: 'transfer' });
  console.log('Amount: ' + amount + ' SOL');
  console.log('Estimated fee: ' + formatUnits(fee, 9) + ' SOL');
  await requireConfirmation(options, 'SEND', 'Review the native SOL transfer', {
    network, from: keypair.publicKey.toBase58(), to: recipient.toBase58(), asset: 'SOL',
    amount, estimatedFee: formatUnits(fee, 9)
  });
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network: `solana-${network}`, asset: 'SOL' });
  const signature = await sendAndConfirmTransaction(connection, tx, [keypair], { commitment: 'confirmed', preflightCommitment: 'confirmed' });
  recordAudit({ type: 'transfer.broadcast', walletName, network: `solana-${network}`, asset: 'SOL', amount: String(amount), to: recipient.toBase58(), txHash: signature, reservationId: policyResult.reservationId, status: 'confirmed' });
  return { signature, network, status: 'confirmed' };
}

async function transferToken(walletName, password, tokenMint, toAddress, amount, network = 'mainnet', options = {}) {
  const connection = getConnection(network, options.rpcUrl);
  await assertCluster(connection, network);
  const keypair = await getKeypair(walletName, password);
  const mint = new PublicKey(tokenMint);
  const recipient = new PublicKey(toAddress);
  const mintInfo = await connection.getAccountInfo(mint, 'confirmed');
  if (!mintInfo) throw new Error('Token mint account not found');
  if (!mintInfo.owner.equals(new PublicKey(tokenProgram.TOKEN_PROGRAM_ADDRESS))) {
    throw new Error('Only classic SPL Token Program mints are supported; Token-2022 extensions are not yet supported');
  }

  const mintState = tokenProgram.getMintDecoder().decode(mintInfo.data);
  const decimals = Number(mintState.decimals);
  const rawAmount = parseUnitsExact(amount, decimals);
  const [sourceAta] = await tokenProgram.findAssociatedTokenPda({ mint, owner: keypair.publicKey, tokenProgram: tokenProgram.TOKEN_PROGRAM_ADDRESS });
  const [destinationAta] = await tokenProgram.findAssociatedTokenPda({ mint, owner: recipient, tokenProgram: tokenProgram.TOKEN_PROGRAM_ADDRESS });
  const sourceAddress = new PublicKey(sourceAta);
  const destinationAddress = new PublicKey(destinationAta);
  const sourceInfo = await connection.getAccountInfo(sourceAddress, 'confirmed');
  if (!sourceInfo || !sourceInfo.owner.equals(new PublicKey(tokenProgram.TOKEN_PROGRAM_ADDRESS))) {
    throw new Error('Source associated token account does not exist or has an unexpected program owner');
  }
  const sourceState = tokenProgram.getTokenDecoder().decode(sourceInfo.data);
  if (sourceState.owner !== keypair.publicKey.toBase58()) throw new Error('Source token account owner does not match wallet');
  if (sourceState.mint !== mint.toBase58()) throw new Error('Source token account mint does not match requested mint');
  if (sourceState.amount < rawAmount) throw new Error('Insufficient SPL token balance');

  const instructions = [];
  const destinationInfo = await connection.getAccountInfo(destinationAddress, 'confirmed');
  if (!destinationInfo) {
    instructions.push(tokenProgram.getCreateAssociatedTokenIdempotentInstruction({
      payer: keypair, ata: destinationAta, owner: recipient, mint
    }));
  } else {
    if (!destinationInfo.owner.equals(new PublicKey(tokenProgram.TOKEN_PROGRAM_ADDRESS))) {
      throw new Error('Destination token account has an unexpected program owner');
    }
    const destinationState = tokenProgram.getTokenDecoder().decode(destinationInfo.data);
    if (destinationState.owner !== recipient.toBase58() || destinationState.mint !== mint.toBase58()) {
      throw new Error('Destination token account owner or mint does not match the requested transfer');
    }
  }

  instructions.push(tokenProgram.getTransferCheckedInstruction({
    source: sourceAta, mint, destination: destinationAta, authority: keypair, amount: rawAmount, decimals
  }));

  const tx = new Transaction().add(...instructions);
  await simulate(connection, tx, keypair);
  const fee = await feeForTransaction(connection, tx);
  const rent = destinationInfo ? 0n : BigInt(await connection.getMinimumBalanceForRentExemption(165));
  const nativeBalance = BigInt(await connection.getBalance(keypair.publicKey, 'confirmed'));
  if (nativeBalance < fee + rent) throw new Error('Insufficient SOL for network fee and destination token-account rent');

  console.log('Network: ' + network);
  console.log('From: ' + keypair.publicKey.toBase58());
  const policyResult = await assertTransferAllowed({ walletName, network: `solana-${network}`, asset: mint.toBase58(), amount: String(amount), to: recipient.toBase58(), operation: 'token-transfer' });
  console.log('Mint: ' + mint.toBase58());
  console.log('To: ' + recipient.toBase58());
  console.log('Destination ATA: ' + destinationAta);
  console.log('Amount: ' + amount + ' (decimals: ' + decimals + ')');
  console.log('Estimated fee: ' + formatUnits(fee, 9) + ' SOL');
  console.log('Destination ATA rent: ' + formatUnits(rent, 9) + ' SOL');
  await requireConfirmation(options, 'SEND SPL', 'Review the SPL token transfer', {
    network, from: keypair.publicKey.toBase58(), to: recipient.toBase58(), mint: mint.toBase58(),
    destinationTokenAccount: destinationAta.toBase58(), amount, decimals,
    estimatedFee: formatUnits(fee, 9), destinationAtaRent: formatUnits(rent, 9)
  });
  claimSpendReservationForBroadcast(policyResult.reservationId, { walletName, network: `solana-${network}`, asset: mint.toBase58() });
  const signature = await sendAndConfirmTransaction(connection, tx, [keypair], { commitment: 'confirmed', preflightCommitment: 'confirmed' });
  recordAudit({ type: 'transfer.broadcast', walletName, network: `solana-${network}`, asset: mint.toBase58(), amount: String(amount), to: recipient.toBase58(), txHash: signature, reservationId: policyResult.reservationId, status: 'confirmed' });
  return { signature, network, destinationTokenAccount: destinationAta, status: 'confirmed' };
}

module.exports = { RPC, CLUSTER_GENESIS_HASHES, getConnection, assertCluster, getKeypair, getBalance, transfer, transferToken };
