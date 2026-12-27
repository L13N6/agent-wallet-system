const { ethers } = require('ethers');
const { saveWallet, ask } = require('./wallet-store');

// Key dan mnemonic langsung dienkripsi, tidak pernah ditampilkan
function generateWallet(name, password) {
    const wallet = ethers.Wallet.createRandom();
    saveWallet(name, 'evm', wallet.privateKey, wallet.mnemonic.phrase, password);
    return { address: wallet.address };
}

async function main() {
    const name = process.argv[2];
    if (!name) throw new Error('Pakai: node generate.js <nama-wallet>');
    const password = await ask('Password store: ', true);
    if (password.length < 12) throw new Error('Password minimal 12 karakter');
    if (password !== await ask('Ulangi password: ', true)) throw new Error('Password tidak sama');
    console.log(`Address: ${generateWallet(name, password).address}`);
}

if (require.main === module) {
    main().catch((e) => { console.error(e.message); process.exitCode = 1; });
}

module.exports = { generateWallet };
