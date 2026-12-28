export enum ProjectState {
  Draft = 'Draft',
  Agreed = 'Agreed',
  Funded = 'Funded',
  Active = 'Active',
  Completed = 'Completed',
  Cancelled = 'Cancelled',
}

export enum FeatureState {
  Pending = 'Pending',
  SubmittedFailed = 'Submitted (tests failed)',
  Passed = 'Passed',
  Disputed = 'Disputed',
  Paid = 'Paid',
  Refunded = 'Refunded',
  Reclaimed = 'Reclaimed',
  /** Closed by a mutual early cancel (FR-6.3); its money was split as both sides agreed. */
  Cancelled = 'Closed early',
}

export enum UserRole {
  Client = 'client',
  Developer = 'developer',
  Reviewer = 'reviewer',
  Admin = 'admin',
}

export enum DisputeStatus {
  Open = 'Open',
  ResolvedPayDeveloper = 'Resolved — Paid developer',
  ResolvedRefundClient = 'Resolved — Refunded client',
  ClosedByMutualCancel = 'Closed — project ended early',
}

export interface NotificationSettings {
  email: string;
  emailEnabled: boolean;
  onSubmission: boolean;
  onTestResult: boolean;
  onReviewWindowEnding: boolean;
  onDisputeOpened: boolean;
  onPaymentReleased: boolean;
}

export interface UserProfile {
  wallet: string;
  displayName: string;
  role: UserRole;
  skills: string[];
  bio: string;
  githubUrl: string;
  avatarUrl?: string;
  onboarded: boolean;
  reviewerApproved?: boolean;
  reviewerSpecialty?: string;
  notifications: NotificationSettings;
  joinedAt: string;
}

export interface TestCheckSpec {
  id: string;
  name: string;
  description: string;
  command: string;
}

export interface TestCheckResult {
  checkId: string;
  name: string;
  passed: boolean;
  durationMs: number;
  summary: string;
  logOutput: string;
}

export interface TestReport {
  id: string;
  featureId: string;
  commitHash: string;
  branch: string;
  executedAt: string;
  overallPassed: boolean;
  totalDurationMs: number;
  runnerSignature: string;
  checks: TestCheckResult[];
}

export interface Feature {
  id: string;
  projectId: string;
  order: number;
  title: string;
  description: string;
  price: number; // testnet USDC (tUSDC)
  deadline: string; // ISO date string
  state: FeatureState;
  checks: TestCheckSpec[];
  submittedRepoUrl?: string;
  submittedCommit?: string;
  submittedAt?: string;
  reviewWindowEndsAt?: string;
  latestReport?: TestReport;
  disputeId?: string;
  settlementTxHash?: string;
  settledAt?: string;
  /** Agreement fingerprint stored on-chain (backend mode). */
  specHash?: string;
}

export interface ChangeRequestNote {
  id: string;
  authorWallet: string;
  authorName: string;
  message: string;
  createdAt: string;
}

/** An offer to end a funded project early with a split of the locked funds (FR-6.3). */
export interface CancelProposal {
  proposedBy: 'client' | 'developer';
  developerAmount: number;
  /** What was still locked when offered; the client gets lockedAmount - developerAmount. */
  lockedAmount: number;
  proposedAt: string;
  /** Set once the other side accepted and the project ended. */
  acceptedAt?: string;
  txHash?: string;
}

export interface Project {
  id: string;
  title: string;
  summary: string;
  repoUrl: string;
  tokenSymbol: string;
  networkName: string;
  contractAddress: string;
  state: ProjectState;
  clientWallet: string;
  developerWallet: string;
  reviewerWallet: string;
  reviewWindowDays: number; // default 5
  gracePeriodDays: number; // default 3
  clientAccepted: boolean;
  developerAccepted: boolean;
  fundedAt?: string;
  fundingTxHash?: string;
  budget?: number;
  lockedAmount: number;
  createdAt: string;
  updatedAt: string;
  features: Feature[];
  changeRequests: ChangeRequestNote[];
  /** Escrow contract project id once registered on-chain (backend mode). */
  onChainProjectId?: string;
  cancelProposal?: CancelProposal | null;
}

export interface Dispute {
  id: string;
  projectId: string;
  projectTitle: string;
  featureId: string;
  featureTitle: string;
  featurePrice: number;
  tokenSymbol: string;
  checkId: string;
  checkName: string;
  openedByWallet: string;
  openedByName: string;
  reviewerWallet: string;
  reason: string;
  evidenceUrl?: string;
  developerResponse?: string;
  status: DisputeStatus;
  resolutionNote?: string;
  resolutionTxHash?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface SessionState {
  wallet: string | null;
  signedMessage: string | null;
  signature: string | null;
  signedAt: string | null;
  isDemoWallet: boolean;
  /** Backend-issued sign-in nonce the signature is over (backend mode). */
  loginNonce?: string;
}

export interface SystemSettings {
  newProjectsPaused: boolean;
  pauseReason: string;
  updatedAt: string;
  updatedBy: string;
}

/** Counters the escrow contract itself keeps per wallet (SRS FR-8.1, FR-8.2). */
export interface OnChainReputation {
  contract: string;
  chainId: number;
  developer: { featuresDelivered: number; featuresPaid: number; disputesWon: number; disputesLost: number };
  client: { projectsFunded: number; featuresPaidOnTime: number; disputesOpened: number; disputesLost: number };
}

export interface WalletRecordSummary {
  profile: UserProfile;
  /** Present when the backend reads a live contract; absent in the local demo mode. */
  onChain?: OnChainReputation | null;
  projectsCompleted: number;
  projectsActive: number;
  featuresPaid: number;
  featuresRefunded: number;
  featuresReclaimed: number;
  disputesWon: number;
  disputesLost: number;
  totalValueSettled: number;
  totalValueRefunded: number;
  tokenSymbol: string;
  onTimeDeliveryRate: number;
  history: Array<{
    id: string;
    escrowRef: string;
    milestoneNumber: number;
    amount: number;
    tokenSymbol: string;
    state: FeatureState;
    settledAt: string;
    txHash: string;
    role: UserRole;
  }>;
}

export interface ProofPayDatabase {
  users: Record<string, UserProfile>;
  projects: Project[];
  disputes: Dispute[];
  settings: SystemSettings;
}
