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
  /** FR-7.7: no reviewer decision within 7 days; all checks had passed, so the developer was paid. */
  TimedOutPayDeveloper = 'No decision — fallback paid developer',
  /** FR-7.7: no reviewer decision within 7 days; checks had failed, so the feature went back to "tests failed". */
  TimedOutNoDecision = 'No decision — back to tests failed',
}

/** An in-app notification (SRS FR-9.1). */
export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  /** App path to open, e.g. /projects/abc. */
  link: string;
  createdAt: string;
  read: boolean;
  /** Also sent by email (backend mode). */
  emailed?: boolean;
}

/** A reviewer's public decision history (SRS FR-7.8): outcomes and timing only. */
export interface ReviewerHistory {
  summary: {
    decided: number;
    paidDeveloper: number;
    refundedClient: number;
    missedDeadline: number;
    open: number;
    averageDaysToDecide: number | null;
  };
  decisions: Array<{
    reference: string;
    outcome: 'paid_developer' | 'refunded_client' | 'no_decision_fallback' | 'closed';
    openedAt: string;
    decidedAt?: string;
    daysToDecide: number | null;
    txHash?: string;
  }>;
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
  /** FR-1.5: GitHub username proven by signing in with GitHub (backend mode). */
  githubLogin?: string;
  githubVerifiedAt?: string;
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
  /** keccak256 of the full stored report; signed by the attester and recorded on-chain (SRS 5.6). */
  reportHash?: string;
  /** Where the full report is stored: local:<hash> or ipfs://<cid> (SRS 3). */
  reportUri?: string;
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
  /** FR-6.4: a later deadline the developer asked for, waiting for the client. */
  extensionRequest?: { newDeadline: string; reason?: string; requestedAt: string } | null;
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
  /** Fees fixed in the agreement, in basis points (100 = 1%). SRS 5.6 rule 6, FR-7.9. */
  platformFeeBps?: number;
  disputeFeeBps?: number;
}

/** Fees for new projects, their caps, and the attester key (NFR-9, SRS 9). */
export interface ChainSettingsInfo {
  chainEnabled: boolean;
  platformFeeBps: number;
  maxPlatformFeeBps: number;
  disputeFeeBps: number;
  maxDisputeFeeBps: number;
  attester?: string;
  pendingAttester?: string | null;
  attesterChangeAvailableAt?: number | null;
  attesterChangeDelaySeconds?: number;
  feeRecipient?: string;
  contract?: string;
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
  /** After this, the 7-day fallback rule can be applied (FR-7.7). Defaults to createdAt + 7 days. */
  reviewerDeadline?: string;
  /** FR-7.9: fee the client staked to open the dispute (0 if the developer opened it). */
  feeAmount?: number;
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
  /** Present for reviewers (FR-7.8). */
  reviewer?: ReviewerHistory | null;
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
  /** Projects both sides ended early, with the agreed split (FR-6.3). */
  endedEarly?: Array<{
    reference: string;
    role: 'client' | 'developer';
    developerAmount: number;
    clientAmount: number | null;
    tokenSymbol: string;
    endedAt: string;
    txHash?: string;
  }>;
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
  /** Demo-mode notifications, keyed by lowercase wallet. */
  notifications?: Record<string, AppNotification[]>;
}
