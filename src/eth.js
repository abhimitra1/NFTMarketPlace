import { BrowserProvider, Contract } from 'ethers';
import { NFT_ADDR, MARKET_ADDR, NFT_ABI, MARKET_ABI } from './config';

export async function getProvider() {
  if (!window.ethereum) throw new Error('MetaMask not found');
  return new BrowserProvider(window.ethereum);
}

export async function getSigner() {
  const provider = await getProvider();
  await provider.send('eth_requestAccounts', []);
  return await provider.getSigner();
}

// Accepts optional { nftAddr, marketAddr } overrides for settings panel
export async function getContracts({ nftAddr, marketAddr } = {}) {
  const signer = await getSigner();
  return {
    nft:    new Contract(nftAddr    || NFT_ADDR,    NFT_ABI,    signer),
    market: new Contract(marketAddr || MARKET_ADDR, MARKET_ABI, signer),
  };
}

// Read-only contracts — no signer needed (used for NFT gallery scanning)
export async function getReadContracts({ nftAddr, marketAddr } = {}) {
  const provider = await getProvider();
  return {
    nft:    new Contract(nftAddr    || NFT_ADDR,    NFT_ABI,    provider),
    market: new Contract(marketAddr || MARKET_ADDR, MARKET_ABI, provider),
  };
}
