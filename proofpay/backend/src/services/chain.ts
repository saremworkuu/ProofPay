import { ethers } from 'ethers';

export const ESCROW_ABI = [
  'function approvedReviewers(address reviewer) view returns (bool)',
  'function paused() view returns (bool)',
  'function attester() view returns (address)',
  'function usedNonces(uint256 projectId, uint256 featureId, uint256 nonce) view returns (bool)',
] as const;

export function getEscrowReadContract(): ethers.Contract {
  const rpcUrl = process.env.RPC_URL?.trim();
  const address = process.env.ESCROW_CONTRACT_ADDRESS?.trim();
  if (!rpcUrl || !address || !ethers.isAddress(address)) {
    throw new Error('RPC_URL and valid ESCROW_CONTRACT_ADDRESS must be set in env.');
  }
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  return new ethers.Contract(address, ESCROW_ABI, provider);
}

export function computeFeatureSpecHash(input: {
  title: string;
  description: string;
  checks: Array<{ name: string; description: string; command: string }>;
}): string {
  return ethers.id(JSON.stringify(input));
}
