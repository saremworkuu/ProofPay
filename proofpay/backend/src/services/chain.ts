import { ethers } from 'ethers';

/**
 * Link between the backend and ProofPayEscrow.sol.
 *
 * When RPC_URL and a non-zero ESCROW_CONTRACT_ADDRESS are configured the
 * backend treats the contract as the source of truth for money: it relays
 * signed test results on-chain and refuses to mark a project Funded or a
 * feature Paid/Refunded/Reclaimed/Disputed until the chain says so.
 *
 * Without them it runs in database-only demo mode (no chain checks).
 */

export const ESCROW_ABI = [
  'function attester() view returns (address)',
  'function paused() view returns (bool)',
  'function nextProjectId() view returns (uint256)',
  'function approvedReviewers(address reviewer) view returns (bool)',
  'function usedNonces(uint256 projectId, uint256 featureId, uint256 nonce) view returns (bool)',
  'function getProject(uint256 projectId) view returns (tuple(address client, address developer, address reviewer, address token, uint256 budget, uint256 reviewWindow, uint256 featureCount, uint256 settledCount, bool clientAccepted, bool developerAccepted, uint8 state))',
  'function getFeature(uint256 projectId, uint256 featureId) view returns (tuple(uint256 price, uint256 deadline, bytes32 specHash, bytes32 latestCommitHash, bytes32 disputedCheckHash, uint256 reviewWindowEndsAt, uint8 state))',
  'function getDeveloperRecord(address account) view returns (tuple(uint64 featuresDelivered, uint64 featuresPaid, uint64 disputesWon, uint64 disputesLost))',
  'function getClientRecord(address account) view returns (tuple(uint64 projectsFunded, uint64 featuresPaidOnTime, uint64 disputesOpened, uint64 disputesLost))',
  'function getCancelProposal(uint256 projectId) view returns (tuple(address proposer, uint256 developerAmount, uint256 lockedAmount))',
  'function lockedBalance(uint256 projectId) view returns (uint256)',
  'function disputeOpenedAt(uint256 projectId, uint256 featureId) view returns (uint256)',
  'function applyReviewerTimeout(uint256 projectId, uint256 featureId)',
  'function submitTestResult(uint256 projectId, uint256 featureId, bytes32 commitHash, bytes32 reportHash, bool passed, uint256 nonce, uint256 deadline, bytes signature)',
  'function reportHashes(uint256 projectId, uint256 featureId) view returns (bytes32)',
  'function pendingAttester() view returns (address)',
  'function attesterChangeAvailableAt() view returns (uint256)',
  'function ATTESTER_CHANGE_DELAY() view returns (uint256)',
  'function platformFeeBps() view returns (uint16)',
  'function disputeFeeBps() view returns (uint16)',
  'function feeRecipient() view returns (address)',
  'function MAX_PLATFORM_FEE_BPS() view returns (uint16)',
  'function MAX_DISPUTE_FEE_BPS() view returns (uint16)',
  'function projectPlatformFeeBps(uint256 projectId) view returns (uint16)',
  'function projectDisputeFeeBps(uint256 projectId) view returns (uint16)',
  'function disputeFeeHeld(uint256 projectId, uint256 featureId) view returns (uint256)',
  'function extensionRequests(uint256 projectId, uint256 featureId) view returns (uint256)',
] as const;

/** Mirrors ProofPayEscrow.ProjectState. */
export const CHAIN_PROJECT_STATES = ['Draft', 'Agreed', 'Funded', 'Active', 'Completed', 'Cancelled'] as const;
/** Mirrors ProofPayEscrow.FeatureState. */
export const CHAIN_FEATURE_STATES = [
  'Pending',
  'SubmittedFailed',
  'Passed',
  'Disputed',
  'Paid',
  'Refunded',
  'Reclaimed',
  'Cancelled',
] as const;

export type ChainProjectState = (typeof CHAIN_PROJECT_STATES)[number];
export type ChainFeatureState = (typeof CHAIN_FEATURE_STATES)[number];

export interface ChainProject {
  client: string;
  developer: string;
  reviewer: string;
  token: string;
  budget: bigint;
  featureCount: bigint;
  state: ChainProjectState;
}

export interface ChainFeature {
  price: bigint;
  deadline: bigint;
  specHash: string;
  latestCommitHash: string;
  reviewWindowEndsAt: bigint;
  state: ChainFeatureState;
}

export class ChainVerificationError extends Error {}

function escrowAddress(): string | null {
  const address = process.env.ESCROW_CONTRACT_ADDRESS?.trim();
  if (!address || !ethers.isAddress(address) || address === ethers.ZeroAddress) return null;
  return ethers.getAddress(address);
}

/** True when a real contract and RPC are configured. */
export function isChainEnabled(): boolean {
  return Boolean(process.env.RPC_URL?.trim() && escrowAddress());
}

let cachedProvider: ethers.JsonRpcProvider | null = null;
function provider(): ethers.JsonRpcProvider {
  if (!cachedProvider) {
    const rpcUrl = process.env.RPC_URL?.trim();
    if (!rpcUrl) throw new Error('RPC_URL must be set in env.');
    cachedProvider = new ethers.JsonRpcProvider(rpcUrl, Number(process.env.CHAIN_ID ?? 11155111), {
      staticNetwork: true,
      // No 250 ms call cache: back-to-back relays must see fresh nonces.
      cacheTimeout: -1,
    });
  }
  return cachedProvider;
}

export function getEscrowReadContract(): ethers.Contract {
  const address = escrowAddress();
  if (!address) throw new Error('A valid non-zero ESCROW_CONTRACT_ADDRESS must be set in env.');
  return new ethers.Contract(address, ESCROW_ABI, provider());
}

/**
 * Wallet that pays gas to relay attestations. submitTestResult can be called by
 * anyone (the signature is what's trusted), so this may be a separate low-value
 * hot wallet. Falls back to the attester key for the MVP.
 */
function relayerWallet(): ethers.Wallet {
  const key = (process.env.RELAYER_PRIVATE_KEY || process.env.ATTESTER_PRIVATE_KEY)?.trim();
  if (!key) throw new Error('RELAYER_PRIVATE_KEY or ATTESTER_PRIVATE_KEY must be set to relay results.');
  return new ethers.Wallet(key, provider());
}

export async function readChainProject(onChainProjectId: string | bigint): Promise<ChainProject> {
  const p = await getEscrowReadContract().getProject(BigInt(onChainProjectId));
  return {
    client: ethers.getAddress(p.client),
    developer: ethers.getAddress(p.developer),
    reviewer: ethers.getAddress(p.reviewer),
    token: ethers.getAddress(p.token),
    budget: p.budget,
    featureCount: p.featureCount,
    state: CHAIN_PROJECT_STATES[Number(p.state)],
  };
}

export async function readChainFeature(
  onChainProjectId: string | bigint,
  featureIndex: number | bigint
): Promise<ChainFeature> {
  const f = await getEscrowReadContract().getFeature(BigInt(onChainProjectId), BigInt(featureIndex));
  return {
    price: f.price,
    deadline: f.deadline,
    specHash: f.specHash,
    latestCommitHash: f.latestCommitHash,
    reviewWindowEndsAt: f.reviewWindowEndsAt,
    state: CHAIN_FEATURE_STATES[Number(f.state)],
  };
}

/** Reputation counters the contract keeps per wallet (SRS FR-8.1, FR-8.2). */
export interface ChainReputation {
  contract: string;
  chainId: number;
  developer: { featuresDelivered: number; featuresPaid: number; disputesWon: number; disputesLost: number };
  client: { projectsFunded: number; featuresPaidOnTime: number; disputesOpened: number; disputesLost: number };
}

export async function readChainReputation(wallet: string): Promise<ChainReputation> {
  const escrow = getEscrowReadContract();
  const [d, c] = await Promise.all([escrow.getDeveloperRecord(wallet), escrow.getClientRecord(wallet)]);
  return {
    contract: escrowAddress() as string,
    chainId: Number(process.env.CHAIN_ID ?? 11155111),
    developer: {
      featuresDelivered: Number(d.featuresDelivered),
      featuresPaid: Number(d.featuresPaid),
      disputesWon: Number(d.disputesWon),
      disputesLost: Number(d.disputesLost),
    },
    client: {
      projectsFunded: Number(c.projectsFunded),
      featuresPaidOnTime: Number(c.featuresPaidOnTime),
      disputesOpened: Number(c.disputesOpened),
      disputesLost: Number(c.disputesLost),
    },
  };
}

/** Token amounts in the database are decimal strings; on-chain they are base units. */
export function toTokenUnits(amount: { toString(): string }): bigint {
  return ethers.parseUnits(amount.toString(), Number(process.env.TOKEN_DECIMALS ?? 6));
}

export interface ChainCancelProposal {
  proposer: string | null;
  developerAmount: bigint;
  lockedAmount: bigint;
}

export async function readChainCancelProposal(onChainProjectId: string | bigint): Promise<ChainCancelProposal> {
  const c = await getEscrowReadContract().getCancelProposal(BigInt(onChainProjectId));
  const proposer = ethers.getAddress(c.proposer);
  return {
    proposer: proposer === ethers.ZeroAddress ? null : proposer,
    developerAmount: c.developerAmount,
    lockedAmount: c.lockedAmount,
  };
}

/** Confirms a client-supplied transaction succeeded and was sent to the escrow contract. */
export async function assertEscrowTxSucceeded(txHash: string): Promise<void> {
  const receipt = await provider().getTransactionReceipt(txHash);
  if (!receipt) throw new ChainVerificationError('Transaction is not mined yet. Try again shortly.');
  if (receipt.status !== 1) throw new ChainVerificationError('Transaction reverted on-chain.');
  if (!receipt.to || ethers.getAddress(receipt.to) !== escrowAddress()) {
    throw new ChainVerificationError('Transaction was not sent to the ProofPay escrow contract.');
  }
}

/**
 * Checks that the on-chain project is the same agreement as the database one:
 * same parties and the same per-feature spec hashes (SRS FR-2.6, FR-3.2).
 */
export function compareAgreement(
  chain: ChainProject,
  chainSpecHashes: string[],
  db: {
    clientWallet: string;
    developerWallet: string;
    reviewerWallet: string;
    featureSpecHashes: string[];
  }
): string | null {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (!same(chain.client, db.clientWallet)) return 'On-chain client does not match the agreement.';
  if (!same(chain.developer, db.developerWallet)) return 'On-chain developer does not match the agreement.';
  if (!same(chain.reviewer, db.reviewerWallet)) return 'On-chain reviewer does not match the agreement.';
  if (Number(chain.featureCount) !== db.featureSpecHashes.length || chainSpecHashes.length !== db.featureSpecHashes.length) {
    return 'On-chain feature count does not match the agreement.';
  }
  for (let i = 0; i < db.featureSpecHashes.length; i++) {
    if (!same(chainSpecHashes[i], db.featureSpecHashes[i])) {
      return `On-chain spec hash for feature ${i + 1} does not match the locked agreement.`;
    }
  }
  return null;
}

/**
 * Throws unless the on-chain feature is in one of the expected states. Used
 * before mirroring a settlement into the database.
 */
export async function assertChainFeatureState(
  onChainProjectId: string | null,
  featureIndex: number,
  expected: ChainFeatureState[]
): Promise<void> {
  if (!onChainProjectId) {
    throw new ChainVerificationError('Project is not linked to an on-chain project id.');
  }
  const f = await readChainFeature(onChainProjectId, featureIndex);
  if (!expected.includes(f.state)) {
    throw new ChainVerificationError(
      `On-chain feature is ${f.state}; expected ${expected.join(' or ')}. Send the transaction first.`
    );
  }
}

export interface RelayResult {
  txHash: string | null;
  alreadyRecorded: boolean;
}

/**
 * Submits a signed TestResult to the contract (SRS FR-4.5) and waits for it to
 * be mined. Idempotent: if the nonce is already used the result is already
 * on-chain (e.g. an earlier attempt's response was lost), so it is not resent.
 */
export async function relayTestResult(input: {
  onChainProjectId: bigint;
  featureIndex: bigint;
  commitBytes32: string;
  reportHash: string;
  passed: boolean;
  nonce: bigint;
  sigDeadline: bigint;
  signature: string;
}): Promise<RelayResult> {
  const escrow = getEscrowReadContract();
  const used: boolean = await escrow.usedNonces(input.onChainProjectId, input.featureIndex, input.nonce);
  if (used) return { txHash: null, alreadyRecorded: true };

  const writable = escrow.connect(relayerWallet()) as ethers.Contract;
  const tx = await writable.submitTestResult(
    input.onChainProjectId,
    input.featureIndex,
    input.commitBytes32,
    input.reportHash,
    input.passed,
    input.nonce,
    input.sigDeadline,
    input.signature
  );
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) {
    throw new ChainVerificationError('submitTestResult reverted on-chain.');
  }
  return { txHash: tx.hash as string, alreadyRecorded: false };
}

/**
 * Sends applyReviewerTimeout (SRS FR-7.7) from the relayer wallet. Anyone may call
 * it on-chain; the backend does so for users so the fallback needs no wallet.
 */
/** When applyReviewerTimeout becomes callable, by the chain's own clock (seconds). */
export async function readReviewerTimeoutStatus(
  onChainProjectId: string,
  featureIndex: number
): Promise<{ availableAt: number; chainNow: number }> {
  const escrow = getEscrowReadContract();
  const [openedAt, block] = await Promise.all([
    escrow.disputeOpenedAt(BigInt(onChainProjectId), BigInt(featureIndex)) as Promise<bigint>,
    provider().getBlock('latest'),
  ]);
  return { availableAt: Number(openedAt) + 7 * 86_400, chainNow: block?.timestamp ?? Math.floor(Date.now() / 1000) };
}

export async function relayReviewerTimeout(onChainProjectId: string, featureIndex: number): Promise<string> {
  const escrow = getEscrowReadContract().connect(relayerWallet()) as ethers.Contract;
  const tx = await escrow.applyReviewerTimeout(BigInt(onChainProjectId), BigInt(featureIndex));
  const receipt = await tx.wait(1);
  if (!receipt || receipt.status !== 1) throw new ChainVerificationError('applyReviewerTimeout reverted on-chain.');
  return tx.hash as string;
}

/** Fees, caps and attester as the contract states them now (NFR-9, SRS 5.6, SRS 9). */
export interface ChainSettings {
  contract: string;
  chainId: number;
  attester: string;
  pendingAttester: string | null;
  attesterChangeAvailableAt: number | null;
  attesterChangeDelaySeconds: number;
  platformFeeBps: number;
  maxPlatformFeeBps: number;
  disputeFeeBps: number;
  maxDisputeFeeBps: number;
  feeRecipient: string;
}

export async function readChainSettings(): Promise<ChainSettings> {
  const e = getEscrowReadContract();
  const [attester, pending, availableAt, delay, platform, maxPlatform, dispute, maxDispute, recipient] =
    await Promise.all([
      e.attester(),
      e.pendingAttester(),
      e.attesterChangeAvailableAt(),
      e.ATTESTER_CHANGE_DELAY(),
      e.platformFeeBps(),
      e.MAX_PLATFORM_FEE_BPS(),
      e.disputeFeeBps(),
      e.MAX_DISPUTE_FEE_BPS(),
      e.feeRecipient(),
    ]);
  const pendingAddr = ethers.getAddress(pending);
  return {
    contract: escrowAddress() as string,
    chainId: Number(process.env.CHAIN_ID ?? 11155111),
    attester: ethers.getAddress(attester),
    pendingAttester: pendingAddr === ethers.ZeroAddress ? null : pendingAddr,
    attesterChangeAvailableAt: pendingAddr === ethers.ZeroAddress ? null : Number(availableAt),
    attesterChangeDelaySeconds: Number(delay),
    platformFeeBps: Number(platform),
    maxPlatformFeeBps: Number(maxPlatform),
    disputeFeeBps: Number(dispute),
    maxDisputeFeeBps: Number(maxDispute),
    feeRecipient: ethers.getAddress(recipient),
  };
}

/** The fees one on-chain project was created with. */
export async function readProjectFees(onChainProjectId: string): Promise<{ platformFeeBps: number; disputeFeeBps: number }> {
  const e = getEscrowReadContract();
  const [platform, dispute] = await Promise.all([
    e.projectPlatformFeeBps(BigInt(onChainProjectId)),
    e.projectDisputeFeeBps(BigInt(onChainProjectId)),
  ]);
  return { platformFeeBps: Number(platform), disputeFeeBps: Number(dispute) };
}

export async function readDisputeFeeHeld(onChainProjectId: string, featureIndex: number): Promise<bigint> {
  return getEscrowReadContract().disputeFeeHeld(BigInt(onChainProjectId), BigInt(featureIndex));
}

/** Deadline the developer asked for on-chain (0 = none), in seconds (FR-6.4). */
export async function readExtensionRequest(onChainProjectId: string, featureIndex: number): Promise<bigint> {
  return getEscrowReadContract().extensionRequests(BigInt(onChainProjectId), BigInt(featureIndex));
}

export async function readReportHash(onChainProjectId: string, featureIndex: number): Promise<string> {
  return getEscrowReadContract().reportHashes(BigInt(onChainProjectId), BigInt(featureIndex));
}

export function fromTokenUnits(amount: bigint): string {
  return ethers.formatUnits(amount, Number(process.env.TOKEN_DECIMALS ?? 6));
}

export function computeFeatureSpecHash(input: {
  title: string;
  description: string;
  checks: Array<{ name: string; description: string; command: string }>;
}): string {
  return ethers.id(JSON.stringify(input));
}
