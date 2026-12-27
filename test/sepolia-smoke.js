'use strict';

const { getProvider, assertNetwork } = require('../evm');
const { getLifiDeployment, UNISWAP_PERMIT2_SPENDER } = require('../lifi');

async function main() {
  const network = 'ethereum-sepolia';
  const provider = getProvider(network);
  const chainId = await assertNetwork(provider, network);
  if (chainId !== 11155111n) throw new Error('Unexpected Sepolia chain ID: ' + chainId);

  const deployment = getLifiDeployment(network);
  const contracts = [
    ['LI.FI Diamond', deployment.diamond],
    ['Uniswap Permit2', UNISWAP_PERMIT2_SPENDER]
  ];

  for (const [label, address] of contracts) {
    const code = await provider.getCode(address);
    if (!code || code === '0x') throw new Error(label + ' has no bytecode on Ethereum Sepolia: ' + address);
    console.log(label + ': verified (' + address + ', ' + ((code.length - 2) / 2) + ' bytes)');
  }

  console.log('Ethereum Sepolia RPC verified (chainId ' + chainId + ', block ' + await provider.getBlockNumber() + ')');
}

main().catch((error) => {
  console.error(error.shortMessage || error.message);
  process.exitCode = 1;
});
