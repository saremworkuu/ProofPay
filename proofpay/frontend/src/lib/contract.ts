import { Interface, formatUnits, parseUnits } from 'ethers';

// Must match proofpay/contracts/contracts/ProofPayEscrow.sol.
export const PROOFPAY_ESCROW_ABI = [
  'function createProject(address developer, address reviewer, address token, uint256 budget, uint256 reviewWindowSeconds, tuple(uint256 price, uint256 deadline, bytes32 specHash)[] featureInputs) returns (uint256 projectId)',
  'function acceptProject(uint256 projectId)',
  'function declineProject(uint256 projectId)',
  'function fundProject(uint256 projectId)',
  'function submitTestResult(uint256 projectId, uint256 featureId, bytes32 commitHash, bool passed, uint256 nonce, uint256 deadline, bytes signature)',
  'function approveAndRelease(uint256 projectId, uint256 featureId)',
  'function releaseAfterWindow(uint256 projectId, uint256 featureId)',
  'function reclaimOverdue(uint256 projectId, uint256 featureId)',
  'function openDispute(uint256 projectId, uint256 featureId, bytes32 checkIdHash)',
  'function resolveDispute(uint256 projectId, uint256 featureId, bool payDeveloper)',
  'function proposeMutualCancel(uint256 projectId, uint256 developerAmount)',
  'function withdrawMutualCancel(uint256 projectId)',
  'function acceptMutualCancel(uint256 projectId, uint256 developerAmount)',
  'function setReviewerApproved(address reviewer, bool approved)',
  'function pauseNewProjects()',
  'function unpauseNewProjects()',
  'function nextProjectId() view returns (uint256)',
  'event ProjectCreated(uint256 indexed projectId, address indexed client, address indexed developer, address reviewer, address token, uint256 budget, uint256 reviewWindow, uint256 featureCount)',
] as const;

export const proofPayContractInterface = new Interface(PROOFPAY_ESCROW_ABI);

export function formatTokenAmount(amount: number, symbol = 'tUSDC'): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${formatted} ${symbol}`;
}

export function toTestnetUnits(amount: number, decimals = 6): string {
  return parseUnits(amount.toFixed(2), decimals).toString();
}

export function fromTestnetUnits(raw: string, decimals = 6): string {
  return formatUnits(raw, decimals);
}

export function generateMockTxHash(label: string): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const seed = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `0x${seed.slice(0, 62)}${(label.length % 16).toString(16)}a`;
}

export function shortenTxHash(hash: string): string {
  if (!hash) return '';
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

export function encodeEscrowCall(
  fn: string,
  args: ReadonlyArray<unknown>
): string {
  try {
    return proofPayContractInterface.encodeFunctionData(fn, args);
  } catch {
    return '0x';
  }
}
