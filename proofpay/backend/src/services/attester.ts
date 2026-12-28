import { ethers } from 'ethers';

export const EIP712_DOMAIN_NAME = 'ProofPayEscrow';
export const EIP712_DOMAIN_VERSION = '1';

export const TEST_RESULT_TYPES = {
  TestResult: [
    { name: 'projectId', type: 'uint256' },
    { name: 'featureId', type: 'uint256' },
    { name: 'commitHash', type: 'bytes32' },
    { name: 'reportHash', type: 'bytes32' },
    { name: 'passed', type: 'bool' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
};

export interface SignTestResultInput {
  onChainProjectId: bigint;
  onChainFeatureIndex: bigint;
  commitHash: string;
  /** keccak256 of the full stored report (0x + 64 hex). */
  reportHash: string;
  passed: boolean;
  nonce: bigint;
  sigDeadline: bigint;
}

function getAttesterWallet(): ethers.Wallet {
  const privateKey = process.env.ATTESTER_PRIVATE_KEY?.trim();
  if (!privateKey) {
    throw new Error('ATTESTER_PRIVATE_KEY is not configured in environment variables.');
  }
  return new ethers.Wallet(privateKey);
}

export function getAttesterAddress(): string {
  return getAttesterWallet().address;
}

/**
 * Signs an EIP-712 TestResult payload matching ProofPayEscrow.sol.
 * Private key is read strictly from process.env.ATTESTER_PRIVATE_KEY and never logged or returned.
 */
export async function signTestResultAttestation(
  input: SignTestResultInput
): Promise<{ signature: string; commitBytes32: string; signerAddress: string }> {
  const wallet = getAttesterWallet();
  const chainId = BigInt(process.env.CHAIN_ID ?? '11155111');
  const verifyingContract = process.env.ESCROW_CONTRACT_ADDRESS?.trim();

  if (!verifyingContract || !ethers.isAddress(verifyingContract)) {
    throw new Error('ESCROW_CONTRACT_ADDRESS must be a valid contract address in env.');
  }

  const commitBytes32 = ethers.id(input.commitHash.trim());
  const domain = {
    name: EIP712_DOMAIN_NAME,
    version: EIP712_DOMAIN_VERSION,
    chainId,
    verifyingContract,
  };

  const value = {
    projectId: input.onChainProjectId,
    featureId: input.onChainFeatureIndex,
    commitHash: commitBytes32,
    reportHash: input.reportHash,
    passed: input.passed,
    nonce: input.nonce,
    deadline: input.sigDeadline,
  };

  const signature = await wallet.signTypedData(domain, TEST_RESULT_TYPES, value);
  return { signature, commitBytes32, signerAddress: wallet.address };
}
