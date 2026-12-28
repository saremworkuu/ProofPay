import { feeAmount, generateMockTxHash } from './contract';
import { IS_BACKEND } from './config';
import { httpApi } from './http-api';
import { buildLoginMessage, generateNonce } from './wallet';
import {
  DEFAULT_GRACE_PERIOD_DAYS,
  DEFAULT_REVIEW_WINDOW_DAYS,
  DEMO_WALLETS,
  INITIAL_MOCK_DB,
  TESTNET_CONTRACT_ADDRESS,
} from './mock-data';
import {
  AppNotification,
  ChainSettingsInfo,
  Dispute,
  DisputeStatus,
  Feature,
  FeatureState,
  Project,
  ProjectState,
  ProofPayDatabase,
  ReviewerHistory,
  SessionState,
  SystemSettings,
  TestCheckSpec,
  UserProfile,
  UserRole,
  WalletRecordSummary,
} from './types';

const DB_STORAGE_KEY = 'proofpay_db_v1';
const SESSION_STORAGE_KEY = 'proofpay_session_v1';

const DAY_MS = 86_400_000;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Demo-mode fees: the same defaults the deploy script sets (SRS 5.6 rule 6, FR-7.9). */
const MOCK_CHAIN_SETTINGS: ChainSettingsInfo = {
  chainEnabled: false,
  platformFeeBps: 0,
  maxPlatformFeeBps: 500,
  disputeFeeBps: 200,
  maxDisputeFeeBps: 1000,
};

function readDb(): ProofPayDatabase {
  if (typeof window === 'undefined') return clone(INITIAL_MOCK_DB);
  try {
    const raw = window.localStorage.getItem(DB_STORAGE_KEY);
    if (!raw) {
      const seeded = clone(INITIAL_MOCK_DB);
      window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return JSON.parse(raw) as ProofPayDatabase;
  } catch {
    return clone(INITIAL_MOCK_DB);
  }
}

function writeDb(db: ProofPayDatabase): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
}

export function resetDemoData(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(clone(INITIAL_MOCK_DB)));
}

export function getSession(): SessionState {
  const empty: SessionState = {
    wallet: null,
    signedMessage: null,
    signature: null,
    signedAt: null,
    isDemoWallet: false,
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return empty;
    return JSON.parse(raw) as SessionState;
  } catch {
    return empty;
  }
}

export function saveSession(session: SessionState): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(SESSION_STORAGE_KEY);
}

export function isFeaturePastGracePeriod(feature: Feature, gracePeriodDays: number): boolean {
  if (feature.state !== FeatureState.Pending && feature.state !== FeatureState.SubmittedFailed) {
    return false;
  }
  const deadlineMs = new Date(feature.deadline).getTime();
  return Date.now() > deadlineMs + gracePeriodDays * DAY_MS;
}

export function isReviewWindowExpired(feature: Feature): boolean {
  if (feature.state !== FeatureState.Passed || !feature.reviewWindowEndsAt) {
    return false;
  }
  return Date.now() >= new Date(feature.reviewWindowEndsAt).getTime();
}

export function getProjectBudget(project: Project): number {
  return project.features.reduce((sum, f) => sum + Number(f.price || 0), 0);
}

const OPEN_FEATURE_STATES = new Set<FeatureState>([
  FeatureState.Pending,
  FeatureState.SubmittedFailed,
  FeatureState.Passed,
  FeatureState.Disputed,
]);

/** Funds still locked for unsettled features: what a mutual early cancel splits (FR-6.3). */
export function getOpenLockedAmount(project: Project): number {
  return project.features
    .filter((f) => OPEN_FEATURE_STATES.has(f.state))
    .reduce((sum, f) => sum + Number(f.price || 0), 0);
}

export function getProjectReleased(project: Project): number {
  return project.features
    .filter((f) => f.state === FeatureState.Paid)
    .reduce((sum, f) => sum + Number(f.price || 0), 0);
}

/** Must match ProofPayEscrow.REVIEWER_TIMEOUT (FR-7.7). */
export const REVIEWER_TIMEOUT_MS = 7 * DAY_MS;

export function getReviewerDeadline(dispute: Dispute): Date {
  return dispute.reviewerDeadline
    ? new Date(dispute.reviewerDeadline)
    : new Date(new Date(dispute.createdAt).getTime() + REVIEWER_TIMEOUT_MS);
}

/** Demo-mode notifications (the backend stores real ones). */
function pushNotice(
  db: ProofPayDatabase,
  wallets: Array<string | undefined>,
  actorWallet: string | undefined,
  notice: { kind: string; title: string; body: string; link: string }
): void {
  db.notifications ??= {};
  const actor = actorWallet?.toLowerCase();
  for (const w of new Set(wallets.filter(Boolean).map((x) => x!.toLowerCase()))) {
    if (w === actor) continue;
    const list = (db.notifications[w] ??= []);
    list.unshift({
      id: `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      read: false,
      ...notice,
    });
    list.splice(50);
  }
}

function mockReviewerHistory(db: ProofPayDatabase, wallet: string): ReviewerHistory | null {
  const mine = db.disputes.filter(
    (d) => d.reviewerWallet.toLowerCase() === wallet && d.status !== DisputeStatus.ClosedByMutualCancel
  );
  const user = db.users[wallet];
  if (mine.length === 0 && !user?.reviewerApproved) return null;
  const outcome = (s: DisputeStatus): ReviewerHistory['decisions'][number]['outcome'] =>
    s === DisputeStatus.ResolvedPayDeveloper
      ? 'paid_developer'
      : s === DisputeStatus.ResolvedRefundClient
        ? 'refunded_client'
        : s === DisputeStatus.TimedOutPayDeveloper || s === DisputeStatus.TimedOutNoDecision
          ? 'no_decision_fallback'
          : 'closed';
  const decisions = mine
    .filter((d) => d.status !== DisputeStatus.Open)
    .map((d) => {
      const reviewerDecided = d.status === DisputeStatus.ResolvedPayDeveloper || d.status === DisputeStatus.ResolvedRefundClient;
      const project = db.projects.find((p) => p.id === d.projectId);
      const order = (project?.features.findIndex((f) => f.id === d.featureId) ?? -1) + 1;
      return {
        reference: `Escrow #${d.projectId.slice(-6).toUpperCase()} · Milestone #${order}`,
        outcome: outcome(d.status),
        openedAt: d.createdAt,
        decidedAt: d.resolvedAt,
        daysToDecide:
          reviewerDecided && d.resolvedAt
            ? Math.round(((new Date(d.resolvedAt).getTime() - new Date(d.createdAt).getTime()) / DAY_MS) * 10) / 10
            : null,
        txHash: d.resolutionTxHash,
      };
    });
  const decided = decisions.filter((d) => d.daysToDecide !== null);
  return {
    summary: {
      decided: decided.length,
      paidDeveloper: decisions.filter((d) => d.outcome === 'paid_developer').length,
      refundedClient: decisions.filter((d) => d.outcome === 'refunded_client').length,
      missedDeadline: decisions.filter((d) => d.outcome === 'no_decision_fallback').length,
      open: mine.filter((d) => d.status === DisputeStatus.Open).length,
      averageDaysToDecide: decided.length
        ? Math.round((decided.reduce((t, d) => t + d.daysToDecide!, 0) / decided.length) * 10) / 10
        : null,
    },
    decisions,
  };
}

function mutualCancelSide(project: Project, wallet: string): 'client' | 'developer' {
  const w = wallet.toLowerCase();
  if (project.clientWallet.toLowerCase() === w) return 'client';
  if (project.developerWallet.toLowerCase() === w) return 'developer';
  throw new Error('Only the client or developer can end the project early.');
}

function maybeCompleteProject(project: Project): void {
  const terminal = new Set([
    FeatureState.Paid,
    FeatureState.Refunded,
    FeatureState.Reclaimed,
  ]);
  if (project.features.length > 0 && project.features.every((f) => terminal.has(f.state))) {
    project.state = ProjectState.Completed;
  }
}

function findUser(db: ProofPayDatabase, wallet: string): UserProfile | null {
  return db.users[wallet.toLowerCase()] ?? null;
}

const mockApi = {
  // ----- sign-in: mock mode builds the message locally (no backend) -----

  async getLoginChallenge(wallet: string): Promise<{ message: string; nonce: string }> {
    const nonce = generateNonce();
    return { message: buildLoginMessage(wallet, nonce), nonce };
  },

  async completeLogin(session: SessionState): Promise<UserProfile | null> {
    return session.wallet ? findUser(readDb(), session.wallet) : null;
  },

  hasSession(): boolean {
    return true;
  },

  signOut(): void {},

  // ----- on-chain steps do not exist in mock mode -----

  async getChainStatus(_project: Project): Promise<{ enabled: boolean; onChainState: string | null }> {
    return { enabled: false, onChainState: null };
  },

  async registerOnChain(_actorWallet: string, _projectId: string): Promise<Project> {
    throw new Error('On-chain registration is only available with a testnet contract configured.');
  },

  async confirmOnChain(_actorWallet: string, _projectId: string): Promise<void> {
    throw new Error('On-chain confirmation is only available with a testnet contract configured.');
  },

  async mintTestTokens(_actorWallet: string): Promise<string> {
    throw new Error('Test tokens are only needed when a testnet contract is configured.');
  },

  async getSettings(): Promise<SystemSettings> {
    return readDb().settings;
  },

  async setNewProjectsPaused(
    actorWallet: string,
    paused: boolean,
    reason: string
  ): Promise<SystemSettings> {
    const db = readDb();
    const actor = findUser(db, actorWallet);
    if (!actor || actor.role !== UserRole.Admin) {
      throw new Error('Only an admin account can pause or resume new projects.');
    }
    db.settings = {
      newProjectsPaused: paused,
      pauseReason: paused ? reason.trim() : '',
      updatedAt: new Date().toISOString(),
      updatedBy: actor.wallet,
    };
    writeDb(db);
    return db.settings;
  },

  async getAllUsers(): Promise<UserProfile[]> {
    return Object.values(readDb().users);
  },

  async getReviewers(): Promise<UserProfile[]> {
    return Object.values(readDb().users).filter((u) => u.role === UserRole.Reviewer);
  },

  async getApprovedReviewers(): Promise<UserProfile[]> {
    return Object.values(readDb().users).filter(
      (u) => u.role === UserRole.Reviewer && u.reviewerApproved
    );
  },

  async setReviewerApproval(
    actorWallet: string,
    reviewerWallet: string,
    approved: boolean
  ): Promise<UserProfile> {
    const db = readDb();
    const actor = findUser(db, actorWallet);
    if (!actor || actor.role !== UserRole.Admin) {
      throw new Error('Only an admin account can manage reviewers.');
    }
    const reviewer = findUser(db, reviewerWallet);
    if (!reviewer) {
      throw new Error('Reviewer account not found.');
    }
    reviewer.role = UserRole.Reviewer;
    reviewer.reviewerApproved = approved;
    writeDb(db);
    return reviewer;
  },

  async addReviewer(
    actorWallet: string,
    input: { wallet: string; displayName: string; specialty: string }
  ): Promise<UserProfile> {
    const db = readDb();
    const actor = findUser(db, actorWallet);
    if (!actor || actor.role !== UserRole.Admin) {
      throw new Error('Only an admin account can add reviewers.');
    }
    const key = input.wallet.trim().toLowerCase();
    const profile: UserProfile = {
      wallet: input.wallet.trim(),
      displayName: input.displayName.trim(),
      role: UserRole.Reviewer,
      skills: input.specialty.trim() ? [input.specialty.trim()] : ['Code review'],
      bio: input.specialty.trim() || 'Independent ProofPay reviewer.',
      githubUrl: '',
      onboarded: true,
      reviewerApproved: true,
      reviewerSpecialty: input.specialty.trim() || 'General software checks',
      joinedAt: new Date().toISOString(),
      notifications: {
        email: '',
        emailEnabled: false,
        onSubmission: false,
        onTestResult: false,
        onReviewWindowEnding: false,
        onDisputeOpened: true,
        onPaymentReleased: false,
      },
    };
    db.users[key] = profile;
    writeDb(db);
    return profile;
  },

  async getUser(wallet: string): Promise<UserProfile | null> {
    return findUser(readDb(), wallet);
  },

  // ----- GitHub link (FR-1.5) and profile deletion (SRS 6.3) -----

  async startGithubLink(): Promise<string> {
    throw new Error('Linking a GitHub account needs the real backend (it signs you in on github.com).');
  },

  async completeGithubLink(_code: string, _state: string): Promise<UserProfile> {
    throw new Error('Linking a GitHub account needs the real backend.');
  },

  async unlinkGithub(wallet: string): Promise<UserProfile> {
    const db = readDb();
    const user = db.users[wallet.toLowerCase()];
    if (!user) throw new Error('User not found.');
    user.githubLogin = undefined;
    user.githubVerifiedAt = undefined;
    user.githubUrl = '';
    writeDb(db);
    return user;
  },

  async deleteProfileData(wallet: string): Promise<UserProfile> {
    const db = readDb();
    const key = wallet.toLowerCase();
    const user = db.users[key];
    if (!user) throw new Error('User not found.');
    db.users[key] = {
      ...user,
      displayName: `${wallet.slice(0, 6)}...${wallet.slice(-4)}`,
      bio: '',
      skills: [],
      githubUrl: '',
      githubLogin: undefined,
      githubVerifiedAt: undefined,
      avatarUrl: undefined,
      reviewerSpecialty: undefined,
      notifications: {
        email: '',
        emailEnabled: false,
        onSubmission: true,
        onTestResult: true,
        onReviewWindowEnding: true,
        onDisputeOpened: true,
        onPaymentReleased: true,
      },
    };
    if (db.notifications) delete db.notifications[key];
    writeDb(db);
    return db.users[key];
  },

  async upsertProfile(
    wallet: string,
    data: Partial<UserProfile> & { displayName: string; role: UserRole }
  ): Promise<UserProfile> {
    const db = readDb();
    const key = wallet.toLowerCase();
    const existing = db.users[key];
    const profile: UserProfile = {
      wallet,
      displayName: data.displayName.trim(),
      role: data.role,
      skills: data.skills ?? existing?.skills ?? [],
      bio: data.bio?.trim() ?? existing?.bio ?? '',
      githubUrl: data.githubUrl?.trim() ?? existing?.githubUrl ?? '',
      avatarUrl: existing?.avatarUrl,
      onboarded: true,
      reviewerApproved:
        data.role === UserRole.Reviewer ? existing?.reviewerApproved ?? false : false,
      reviewerSpecialty: data.reviewerSpecialty ?? existing?.reviewerSpecialty,
      joinedAt: existing?.joinedAt ?? new Date().toISOString(),
      notifications: data.notifications ??
        existing?.notifications ?? {
          email: '',
          emailEnabled: false,
          onSubmission: true,
          onTestResult: true,
          onReviewWindowEnding: true,
          onDisputeOpened: true,
          onPaymentReleased: true,
        },
    };
    db.users[key] = profile;
    writeDb(db);
    return profile;
  },

  async getProjectsForUser(wallet?: string | null): Promise<Project[]> {
    const db = readDb();
    if (!wallet) return db.projects;
    const user = findUser(db, wallet);
    const w = wallet.toLowerCase();
    if (user?.role === UserRole.Admin || user?.role === UserRole.Reviewer) {
      return db.projects;
    }
    return db.projects.filter(
      (p) =>
        p.clientWallet.toLowerCase() === w ||
        p.developerWallet.toLowerCase() === w ||
        p.reviewerWallet.toLowerCase() === w
    );
  },

  async getAllProjects(): Promise<Project[]> {
    return readDb().projects;
  },

  async getProjectById(projectId: string): Promise<Project | null> {
    return readDb().projects.find((p) => p.id === projectId) ?? null;
  },

  async createProject(
    clientWallet: string,
    input: {
      title: string;
      summary: string;
      repoUrl: string;
      developerWallet: string;
      reviewerWallet: string;
      reviewWindowDays?: number;
      budget?: number;
      features: Array<{
        title: string;
        description: string;
        price: number;
        deadline: string;
        checks: TestCheckSpec[];
      }>;
    }
  ): Promise<Project> {
    const db = readDb();
    if (db.settings.newProjectsPaused) {
      throw new Error(
        'Creating new projects is currently paused by an admin. Existing escrowed projects continue normally.'
      );
    }
    const actor = findUser(db, clientWallet);
    if (!actor || actor.role !== UserRole.Client) {
      throw new Error('Only client accounts can create a new project.');
    }
    if (input.features.length === 0) {
      throw new Error('Add at least one feature before saving.');
    }
    const featureSum = input.features.reduce((sum, f) => sum + Number(f.price || 0), 0);
    if (featureSum <= 0) {
      throw new Error('Total feature prices must be greater than 0.');
    }
    const declaredBudget = input.budget !== undefined ? Number(input.budget) : featureSum;
    if (Math.abs(declaredBudget - featureSum) > 0.001) {
      throw new Error(
        `Feature prices (${featureSum} tUSDC) must add up to the project budget (${declaredBudget} tUSDC).`
      );
    }

    const projectId = `proj-${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();
    const project: Project = {
      id: projectId,
      title: input.title.trim(),
      summary: input.summary.trim(),
      repoUrl: input.repoUrl.trim(),
      tokenSymbol: 'tUSDC',
      networkName: 'Sepolia Testnet',
      contractAddress: TESTNET_CONTRACT_ADDRESS,
      state: ProjectState.Draft,
      clientWallet: actor.wallet,
      developerWallet: input.developerWallet.trim(),
      reviewerWallet: input.reviewerWallet.trim(),
      reviewWindowDays: input.reviewWindowDays || DEFAULT_REVIEW_WINDOW_DAYS,
      gracePeriodDays: DEFAULT_GRACE_PERIOD_DAYS,
      clientAccepted: true,
      developerAccepted: false,
      budget: declaredBudget,
      lockedAmount: 0,
      platformFeeBps: MOCK_CHAIN_SETTINGS.platformFeeBps,
      disputeFeeBps: MOCK_CHAIN_SETTINGS.disputeFeeBps,
      createdAt: nowIso,
      updatedAt: nowIso,
      changeRequests: [],
      features: input.features.map((f, idx) => ({
        id: `feat-${projectId}-${idx + 1}`,
        projectId,
        order: idx + 1,
        title: f.title.trim(),
        description: f.description.trim(),
        price: Number(f.price),
        deadline: f.deadline,
        state: FeatureState.Pending,
        checks: f.checks.map((c, cIdx) => ({
          id: c.id || `check-${idx + 1}-${cIdx + 1}`,
          name: c.name.trim(),
          description: c.description.trim(),
          command: c.command.trim(),
        })),
      })),
    };

    db.projects.unshift(project);
    writeDb(db);
    return project;
  },

  async updateDraftFeatures(
    actorWallet: string,
    projectId: string,
    features: Feature[],
    budget?: number
  ): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.state !== ProjectState.Draft) {
      throw new Error('After both sides accept, nothing in the agreement can be edited.');
    }
    if (project.clientWallet.toLowerCase() !== actorWallet.toLowerCase()) {
      throw new Error('Only the client can update draft features.');
    }
    const featureSum = features.reduce((sum, f) => sum + Number(f.price || 0), 0);
    const targetBudget =
      budget !== undefined ? Number(budget) : project.budget ?? featureSum;
    if (Math.abs(targetBudget - featureSum) > 0.001) {
      throw new Error(
        `Feature prices (${featureSum} ${project.tokenSymbol}) must add up to the project budget (${targetBudget} ${project.tokenSymbol}).`
      );
    }
    project.budget = targetBudget;
    project.features = features.map((f, i) => ({ ...f, order: i + 1 }));
    // Updating terms resets developer acceptance so both sides review the final terms.
    project.clientAccepted = true;
    project.developerAccepted = false;
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return project;
  },

  async acceptProject(actorWallet: string, projectId: string): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.state !== ProjectState.Draft) {
      throw new Error('This project is no longer a draft.');
    }
    const w = actorWallet.toLowerCase();
    if (project.clientWallet.toLowerCase() === w) {
      project.clientAccepted = true;
    } else if (project.developerWallet.toLowerCase() === w) {
      project.developerAccepted = true;
    } else {
      throw new Error('Only the client or developer on this project can accept.');
    }
    if (project.clientAccepted && project.developerAccepted) {
      project.state = ProjectState.Agreed;
    }
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return project;
  },

  async requestProjectChanges(
    actorWallet: string,
    projectId: string,
    message: string
  ): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.state !== ProjectState.Draft) {
      throw new Error('Changes can only be requested while the project is in Draft.');
    }
    const actor = findUser(db, actorWallet);
    if (
      project.clientWallet.toLowerCase() !== actorWallet.toLowerCase() &&
      project.developerWallet.toLowerCase() !== actorWallet.toLowerCase()
    ) {
      throw new Error('Only project participants can request changes.');
    }
    project.changeRequests.unshift({
      id: `cr-${Date.now().toString(36)}`,
      authorWallet: actorWallet,
      authorName: actor?.displayName ?? actorWallet.slice(0, 8),
      message: message.trim(),
      createdAt: new Date().toISOString(),
    });
    project.developerAccepted = false;
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return project;
  },

  async declineProject(actorWallet: string, projectId: string): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.state !== ProjectState.Draft && project.state !== ProjectState.Agreed) {
      throw new Error('Funded projects cannot be declined or cancelled from the draft screen.');
    }
    const w = actorWallet.toLowerCase();
    if (project.clientWallet.toLowerCase() !== w && project.developerWallet.toLowerCase() !== w) {
      throw new Error('Only project participants can decline this project.');
    }
    project.state = ProjectState.Cancelled;
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return project;
  },

  async fundProject(actorWallet: string, projectId: string): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.state !== ProjectState.Agreed) {
      throw new Error('Both sides must accept before funding the escrow contract.');
    }
    if (project.clientWallet.toLowerCase() !== actorWallet.toLowerCase()) {
      throw new Error('Only the client can deposit the project budget.');
    }
    const total = getProjectBudget(project);
    project.lockedAmount = total;
    project.fundedAt = new Date().toISOString();
    project.fundingTxHash = generateMockTxHash(`fund-${project.id}`);
    project.state = ProjectState.Funded;
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return project;
  },

  async submitFeatureCommit(
    actorWallet: string,
    projectId: string,
    featureId: string,
    commitHash: string,
    simulateResult: 'pass' | 'fail' = 'pass',
    repoUrl?: string
  ): Promise<Feature> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.developerWallet.toLowerCase() !== actorWallet.toLowerCase()) {
      throw new Error('Only the assigned developer can submit a commit.');
    }
    if (project.state !== ProjectState.Funded && project.state !== ProjectState.Active) {
      throw new Error('Project must be funded before submitting features.');
    }
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature) throw new Error('Feature not found.');
    if (feature.state !== FeatureState.Pending && feature.state !== FeatureState.SubmittedFailed) {
      throw new Error('Commits can only be submitted for Pending or failed features.');
    }

    const cleanRepoUrl = (repoUrl ?? project.repoUrl).trim();
    if (!/^https?:\/\//i.test(cleanRepoUrl)) {
      throw new Error('Enter a valid repository link starting with https://');
    }

    const cleanHash = commitHash.trim().slice(0, 40) || 'e4a1f9c';
    const now = Date.now();
    const checkResults = feature.checks.map((check, idx) => {
      const shouldFail = simulateResult === 'fail' && idx === feature.checks.length - 1;
      return {
        checkId: check.id,
        name: check.name,
        passed: !shouldFail,
        durationMs: 1200 + idx * 430,
        summary: shouldFail
          ? `Assertion failed on ${check.name}. Review logs, fix on branch, and resubmit.`
          : `All assertions passed against commit ${cleanHash.slice(0, 7)}.`,
        logOutput: shouldFail
          ? `FAIL ${check.name}\n  Repo: ${cleanRepoUrl}\n  Expected condition to hold on ${cleanHash.slice(0, 7)}.\n  Received mismatch during integration assertion.`
          : `PASS ${check.name}\n  Repo: ${cleanRepoUrl}\n  Commit ${cleanHash.slice(0, 7)} verified in isolated runner.`,
      };
    });
    const overallPassed = checkResults.every((r) => r.passed);

    feature.submittedRepoUrl = cleanRepoUrl;
    feature.submittedCommit = cleanHash.slice(0, 10);
    feature.submittedAt = new Date(now).toISOString();
    feature.latestReport = {
      id: `rep-${Date.now().toString(36)}`,
      featureId: feature.id,
      commitHash: feature.submittedCommit,
      branch: `feat/${feature.id.replace('feat-', '')}`,
      executedAt: new Date(now).toISOString(),
      overallPassed,
      totalDurationMs: checkResults.reduce((s, r) => s + r.durationMs, 0),
      runnerSignature: `0x${cleanHash.slice(0, 4).padEnd(4, 'a')}…${Date.now().toString(16).slice(-4)}`,
      checks: checkResults,
    };

    if (overallPassed) {
      feature.state = FeatureState.Passed;
      feature.reviewWindowEndsAt = new Date(
        now + project.reviewWindowDays * DAY_MS
      ).toISOString();
    } else {
      feature.state = FeatureState.SubmittedFailed;
      feature.reviewWindowEndsAt = undefined;
    }

    if (project.state === ProjectState.Funded) {
      project.state = ProjectState.Active;
    }
    project.updatedAt = new Date(now).toISOString();
    writeDb(db);
    return feature;
  },

  async approveAndReleaseFeature(
    actorWallet: string,
    projectId: string,
    featureId: string
  ): Promise<Feature> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature) throw new Error('Feature not found.');
    if (feature.state !== FeatureState.Passed) {
      throw new Error('Only Passed features can be released.');
    }

    const w = actorWallet.toLowerCase();
    const isClient = project.clientWallet.toLowerCase() === w;
    const isDev = project.developerWallet.toLowerCase() === w;
    const windowExpired = isReviewWindowExpired(feature);

    if (!isClient && !(isDev && windowExpired)) {
      throw new Error(
        'Only the client can approve early. Developers can release once the review window ends.'
      );
    }

    feature.state = FeatureState.Paid;
    feature.settledAt = new Date().toISOString();
    feature.settlementTxHash = generateMockTxHash(`release-${feature.id}`);
    maybeCompleteProject(project);
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return feature;
  },

  async fastForwardReviewWindow(
    projectId: string,
    featureId: string
  ): Promise<Feature> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature) throw new Error('Feature not found.');
    if (feature.state !== FeatureState.Passed) {
      throw new Error('Review window only applies to Passed features.');
    }
    feature.reviewWindowEndsAt = new Date(Date.now() - 60_000).toISOString();
    writeDb(db);
    return feature;
  },

  async reclaimOverdueFeature(
    actorWallet: string,
    projectId: string,
    featureId: string
  ): Promise<Feature> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.clientWallet.toLowerCase() !== actorWallet.toLowerCase()) {
      throw new Error('Only the client can reclaim an overdue feature.');
    }
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature) throw new Error('Feature not found.');
    if (!isFeaturePastGracePeriod(feature, project.gracePeriodDays)) {
      throw new Error(
        `This feature can only be reclaimed after its deadline plus the ${project.gracePeriodDays}-day grace period.`
      );
    }
    feature.state = FeatureState.Reclaimed;
    feature.settledAt = new Date().toISOString();
    feature.settlementTxHash = generateMockTxHash(`reclaim-${feature.id}`);
    maybeCompleteProject(project);
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return feature;
  },

  // ----- mutual early cancel (FR-6.3), same rules as the contract -----

  async proposeMutualCancel(actorWallet: string, projectId: string, developerAmount: number): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const side = mutualCancelSide(project, actorWallet);
    if (project.state !== ProjectState.Funded && project.state !== ProjectState.Active) {
      throw new Error('Only a funded project can be ended early by mutual agreement.');
    }
    const locked = getOpenLockedAmount(project);
    if (!(developerAmount >= 0 && developerAmount <= locked)) {
      throw new Error(`The developer's share must be between 0 and the locked ${locked}.`);
    }
    project.cancelProposal = {
      proposedBy: side,
      developerAmount,
      lockedAmount: locked,
      proposedAt: new Date().toISOString(),
    };
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return project;
  },

  async withdrawMutualCancel(actorWallet: string, projectId: string): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const offer = project.cancelProposal;
    if (!offer || offer.acceptedAt) throw new Error('There is no open offer to withdraw.');
    if (offer.proposedBy !== mutualCancelSide(project, actorWallet)) {
      throw new Error('Only the side that made the offer can withdraw it.');
    }
    project.cancelProposal = null;
    writeDb(db);
    return project;
  },

  async acceptMutualCancel(actorWallet: string, projectId: string): Promise<Project> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const offer = project.cancelProposal;
    if (!offer || offer.acceptedAt) throw new Error('There is no open offer to accept.');
    if (offer.proposedBy === mutualCancelSide(project, actorWallet)) {
      throw new Error('The other side has to accept your offer.');
    }
    if (getOpenLockedAmount(project) !== offer.lockedAmount) {
      throw new Error('A feature settled after this offer was made. Make a new offer.');
    }
    const now = new Date().toISOString();
    const txHash = generateMockTxHash(`mutual-cancel-${project.id}`);
    for (const f of project.features) {
      if (!OPEN_FEATURE_STATES.has(f.state)) continue;
      for (const d of db.disputes) {
        if (d.featureId === f.id && d.status === DisputeStatus.Open) {
          d.status = DisputeStatus.ClosedByMutualCancel;
          d.resolvedAt = now;
        }
      }
      f.state = FeatureState.Cancelled;
      f.settledAt = now;
      f.settlementTxHash = txHash;
    }
    project.state = ProjectState.Cancelled;
    project.lockedAmount = 0;
    project.cancelProposal = { ...offer, acceptedAt: now, txHash };
    project.updatedAt = now;
    writeDb(db);
    return project;
  },

  async openDispute(
    actorWallet: string,
    projectId: string,
    featureId: string,
    input: { checkId: string; reason: string; evidenceUrl?: string }
  ): Promise<Dispute> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    const w = actorWallet.toLowerCase();
    if (project.clientWallet.toLowerCase() !== w && project.developerWallet.toLowerCase() !== w) {
      throw new Error('Only the client or developer can open a dispute.');
    }
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature) throw new Error('Feature not found.');
    if (feature.state !== FeatureState.Passed && feature.state !== FeatureState.SubmittedFailed) {
      throw new Error('Disputes can only be opened on Submitted or Passed features.');
    }
    const check = feature.checks.find((c) => c.id === input.checkId);
    if (!check) {
      throw new Error('Please choose one named automated check to dispute.');
    }
    const actor = findUser(db, actorWallet);
    const dispute: Dispute = {
      id: `disp-${Date.now().toString(36)}`,
      projectId: project.id,
      projectTitle: project.title,
      featureId: feature.id,
      featureTitle: feature.title,
      featurePrice: feature.price,
      tokenSymbol: project.tokenSymbol,
      checkId: check.id,
      checkName: check.name,
      openedByWallet: actorWallet,
      openedByName: actor?.displayName ?? actorWallet.slice(0, 8),
      reviewerWallet: project.reviewerWallet,
      reason: input.reason.trim(),
      evidenceUrl: input.evidenceUrl?.trim() || undefined,
      status: DisputeStatus.Open,
      createdAt: new Date().toISOString(),
      feeAmount:
        project.clientWallet.toLowerCase() === w
          ? feeAmount(feature.price, project.disputeFeeBps ?? MOCK_CHAIN_SETTINGS.disputeFeeBps)
          : 0,
    };

    feature.state = FeatureState.Disputed;
    feature.disputeId = dispute.id;
    db.disputes.unshift(dispute);
    project.updatedAt = new Date().toISOString();
    writeDb(db);
    return dispute;
  },

  // ----- deadline extension (FR-6.4), same rules as the contract -----

  async requestDeadlineExtension(
    actorWallet: string,
    projectId: string,
    featureId: string,
    newDeadline: string,
    reason: string
  ): Promise<Feature> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.developerWallet.toLowerCase() !== actorWallet.toLowerCase()) {
      throw new Error('Only the developer can ask for more time.');
    }
    if (project.state !== ProjectState.Funded && project.state !== ProjectState.Active) {
      throw new Error('Deadlines can only be extended while the project is funded.');
    }
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature) throw new Error('Feature not found.');
    if (feature.state !== FeatureState.Pending && feature.state !== FeatureState.SubmittedFailed) {
      throw new Error('Only an unfinished feature can get a later deadline.');
    }
    const ms = new Date(newDeadline).getTime();
    if (!Number.isFinite(ms) || ms <= new Date(feature.deadline).getTime() || ms <= Date.now()) {
      throw new Error('The new deadline must be later than the current one and in the future.');
    }
    feature.extensionRequest = {
      newDeadline: new Date(ms).toISOString(),
      reason: reason.trim() || undefined,
      requestedAt: new Date().toISOString(),
    };
    pushNotice(db, [project.clientWallet], actorWallet, {
      kind: 'Extension',
      title: `More time requested: ${feature.title}`,
      body: `The developer asked to move the deadline to ${new Date(ms).toUTCString()}.`,
      link: `/projects/${project.id}/features/${feature.id}`,
    });
    writeDb(db);
    return feature;
  },

  async respondDeadlineExtension(
    actorWallet: string,
    projectId: string,
    featureId: string,
    accept: boolean
  ): Promise<Feature> {
    const db = readDb();
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found.');
    if (project.clientWallet.toLowerCase() !== actorWallet.toLowerCase()) {
      throw new Error('Only the client can accept or refuse more time.');
    }
    const feature = project.features.find((f) => f.id === featureId);
    if (!feature?.extensionRequest) throw new Error('There is no open request for more time.');
    const requested = feature.extensionRequest.newDeadline;
    if (accept) feature.deadline = requested;
    feature.extensionRequest = null;
    pushNotice(db, [project.developerWallet], actorWallet, {
      kind: 'Extension',
      title: `${accept ? 'Extension accepted' : 'Extension refused'}: ${feature.title}`,
      body: accept ? `The new deadline is ${new Date(requested).toUTCString()}.` : 'The original deadline stays.',
      link: `/projects/${project.id}/features/${feature.id}`,
    });
    writeDb(db);
    return feature;
  },

  // ----- fees, attester and stored reports (NFR-9, SRS 3, SRS 9) -----

  async getChainSettings(): Promise<ChainSettingsInfo> {
    return { ...MOCK_CHAIN_SETTINGS };
  },

  async getStoredReport(_reportHash: string): Promise<{ reportUri: string | null; report: Record<string, unknown> }> {
    throw new Error('Stored reports are only available with the real backend.');
  },

  // ----- notifications (FR-9.1) -----

  async getNotifications(wallet: string): Promise<{ notifications: AppNotification[]; unread: number }> {
    const list = readDb().notifications?.[wallet.toLowerCase()] ?? [];
    return { notifications: list, unread: list.filter((n) => !n.read).length };
  },

  async markNotificationsRead(wallet: string, ids: string[] | 'all'): Promise<void> {
    const db = readDb();
    for (const n of db.notifications?.[wallet.toLowerCase()] ?? []) {
      if (ids === 'all' || ids.includes(n.id)) n.read = true;
    }
    writeDb(db);
  },

  /** FR-7.7: the 7-day fallback when the reviewer has not decided. Same rule as the contract. */
  async applyDisputeTimeout(actorWallet: string, disputeId: string): Promise<Dispute> {
    const db = readDb();
    const dispute = db.disputes.find((d) => d.id === disputeId);
    if (!dispute) throw new Error('Dispute not found.');
    if (dispute.status !== DisputeStatus.Open) throw new Error('This dispute is already closed.');
    if (Date.now() < getReviewerDeadline(dispute).getTime()) {
      throw new Error('The reviewer still has time to decide.');
    }
    const project = db.projects.find((p) => p.id === dispute.projectId);
    const feature = project?.features.find((f) => f.id === dispute.featureId);
    if (!project || !feature) throw new Error('Feature not found.');
    const checksPassed = Boolean(feature.reviewWindowEndsAt);
    const now = new Date().toISOString();
    dispute.status = checksPassed ? DisputeStatus.TimedOutPayDeveloper : DisputeStatus.TimedOutNoDecision;
    dispute.resolvedAt = now;
    dispute.resolutionNote = checksPassed
      ? 'No reviewer decision within 7 days. All checks had passed, so the developer was paid (fallback rule).'
      : 'No reviewer decision within 7 days. The checks had not passed, so the feature returned to "tests failed".';
    if (checksPassed) {
      feature.state = FeatureState.Paid;
      feature.settledAt = now;
      feature.settlementTxHash = generateMockTxHash(`timeout-${feature.id}`);
      dispute.resolutionTxHash = feature.settlementTxHash;
      maybeCompleteProject(project);
    } else {
      feature.state = FeatureState.SubmittedFailed;
    }
    pushNotice(db, [project.clientWallet, project.developerWallet], actorWallet, {
      kind: 'Decision',
      title: `Dispute decided: ${feature.title}`,
      body: dispute.resolutionNote,
      link: `/projects/${project.id}/features/${feature.id}`,
    });
    writeDb(db);
    return dispute;
  },

  async getDisputes(): Promise<Dispute[]> {
    return readDb().disputes;
  },

  async getDisputeById(disputeId: string): Promise<Dispute | null> {
    return readDb().disputes.find((d) => d.id === disputeId) ?? null;
  },

  async resolveDispute(
    reviewerWallet: string,
    disputeId: string,
    decision: 'pay_developer' | 'refund_client',
    note: string
  ): Promise<Dispute> {
    const db = readDb();
    const dispute = db.disputes.find((d) => d.id === disputeId);
    if (!dispute) throw new Error('Dispute not found.');
    if (dispute.status !== DisputeStatus.Open) {
      throw new Error('This dispute has already been resolved.');
    }
    if (dispute.reviewerWallet.toLowerCase() !== reviewerWallet.toLowerCase()) {
      throw new Error('Only the reviewer assigned to this project can resolve this dispute.');
    }
    const project = db.projects.find((p) => p.id === dispute.projectId);
    const feature = project?.features.find((f) => f.id === dispute.featureId);
    if (!project || !feature) throw new Error('Linked project or feature not found.');

    const txHash = generateMockTxHash(`resolve-${dispute.id}`);
    const nowIso = new Date().toISOString();

    dispute.status =
      decision === 'pay_developer'
        ? DisputeStatus.ResolvedPayDeveloper
        : DisputeStatus.ResolvedRefundClient;
    dispute.resolutionNote = note.trim();
    dispute.resolutionTxHash = txHash;
    dispute.resolvedAt = nowIso;

    feature.state = decision === 'pay_developer' ? FeatureState.Paid : FeatureState.Refunded;
    feature.settledAt = nowIso;
    feature.settlementTxHash = txHash;
    maybeCompleteProject(project);
    project.updatedAt = nowIso;
    writeDb(db);
    return dispute;
  },

  async getPublicRecord(wallet: string): Promise<WalletRecordSummary | null> {
    const db = readDb();
    const w = wallet.toLowerCase();
    const profile =
      db.users[w] ??
      (w.startsWith('0x')
        ? {
            wallet,
            displayName: `${wallet.slice(0, 6)}…${wallet.slice(-4)}`,
            role: UserRole.Developer,
            skills: [],
            bio: 'Public testnet wallet record.',
            githubUrl: '',
            onboarded: false,
            joinedAt: new Date().toISOString(),
            notifications: {
              email: '',
              emailEnabled: false,
              onSubmission: false,
              onTestResult: false,
              onReviewWindowEnding: false,
              onDisputeOpened: false,
              onPaymentReleased: false,
            },
          }
        : null);
    if (!profile) return null;

    const involved = db.projects.filter(
      (p) =>
        p.clientWallet.toLowerCase() === w ||
        p.developerWallet.toLowerCase() === w ||
        p.reviewerWallet.toLowerCase() === w
    );

    const history: WalletRecordSummary['history'] = [];
    let featuresPaid = 0;
    let featuresRefunded = 0;
    let featuresReclaimed = 0;
    let totalValueSettled = 0;
    let totalValueRefunded = 0;
    let onTimeCount = 0;
    let submittedTotal = 0;

    for (const p of involved) {
      const isClient = p.clientWallet.toLowerCase() === w;
      const isDev = p.developerWallet.toLowerCase() === w;
      const role = isClient ? UserRole.Client : isDev ? UserRole.Developer : UserRole.Reviewer;
      const escrowRef = `Escrow #${p.id.slice(-3).toUpperCase()}`;

      for (const f of p.features) {
        if (f.submittedAt && isDev) {
          submittedTotal += 1;
          if (new Date(f.submittedAt).getTime() <= new Date(f.deadline).getTime()) {
            onTimeCount += 1;
          }
        }
        if (
          f.state === FeatureState.Paid ||
          f.state === FeatureState.Refunded ||
          f.state === FeatureState.Reclaimed
        ) {
          if (f.state === FeatureState.Paid) {
            featuresPaid += 1;
            totalValueSettled += f.price;
          } else if (f.state === FeatureState.Refunded) {
            featuresRefunded += 1;
            totalValueRefunded += f.price;
          } else if (f.state === FeatureState.Reclaimed) {
            featuresReclaimed += 1;
            totalValueRefunded += f.price;
          }
          history.push({
            id: `${p.id}-${f.id}`,
            escrowRef,
            milestoneNumber: f.order,
            amount: f.price,
            tokenSymbol: p.tokenSymbol,
            state: f.state,
            settledAt: f.settledAt ?? p.updatedAt,
            txHash: f.settlementTxHash ?? '',
            role,
          });
        }
      }
    }

    const disputesInvolved = db.disputes.filter(
      (d) =>
        d.openedByWallet.toLowerCase() === w ||
        db.projects.some(
          (p) => p.id === d.projectId && p.developerWallet.toLowerCase() === w
        )
    );
    let disputesWon = 0;
    let disputesLost = 0;
    for (const d of disputesInvolved) {
      if (d.status === DisputeStatus.Open) continue;
      const proj = db.projects.find((p) => p.id === d.projectId);
      const isDev = proj?.developerWallet.toLowerCase() === w;
      const devWon = d.status === DisputeStatus.ResolvedPayDeveloper;
      if ((isDev && devWon) || (!isDev && !devWon)) disputesWon += 1;
      else disputesLost += 1;
    }

    history.sort((a, b) => new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime());

    return {
      profile: {
        ...profile,
        notifications: {
          email: '',
          emailEnabled: false,
          onSubmission: false,
          onTestResult: false,
          onReviewWindowEnding: false,
          onDisputeOpened: false,
          onPaymentReleased: false,
        },
      },
      projectsCompleted: involved.filter((p) => p.state === ProjectState.Completed).length,
      projectsActive: involved.filter(
        (p) => p.state === ProjectState.Active || p.state === ProjectState.Funded
      ).length,
      featuresPaid,
      featuresRefunded,
      featuresReclaimed,
      disputesWon,
      disputesLost,
      totalValueSettled,
      totalValueRefunded,
      tokenSymbol: 'tUSDC',
      onTimeDeliveryRate: submittedTotal > 0 ? Math.round((onTimeCount / submittedTotal) * 100) : 100,
      history,
      endedEarly: involved
        .filter((p) => p.state === ProjectState.Cancelled && p.cancelProposal?.acceptedAt)
        .map((p) => ({
          reference: `Escrow #${p.id.slice(-6).toUpperCase()}`,
          role: p.clientWallet.toLowerCase() === w ? ('client' as const) : ('developer' as const),
          developerAmount: p.cancelProposal!.developerAmount,
          clientAmount: p.cancelProposal!.lockedAmount - p.cancelProposal!.developerAmount,
          tokenSymbol: p.tokenSymbol,
          endedAt: p.cancelProposal!.acceptedAt!,
          txHash: p.cancelProposal!.txHash,
        })),
      reviewer: mockReviewerHistory(db, w),
    };
  },
};

// Demo mode: after each successful action, add the notifications the backend would send (FR-9.1).
/* eslint-disable @typescript-eslint/no-explicit-any */
type Notice = { to: Array<string | undefined>; kind: string; title: string; body: string; link: string };
const MOCK_NOTICES: { [K in keyof typeof mockApi]?: (args: any[], result: any, db: ProofPayDatabase) => Notice[] } = {
  createProject: (_a, p: Project) => [
    { to: [p.developerWallet], kind: 'Invitation', title: `New project invitation: ${p.title}`, body: 'Review the features, prices and agreed checks, then accept, ask for changes or decline.', link: `/projects/${p.id}` },
    { to: [p.reviewerWallet], kind: 'Invitation', title: `Proposed as reviewer: ${p.title}`, body: 'You will only be asked to act if a dispute is opened.', link: `/projects/${p.id}` },
  ],
  acceptProject: (_a, p: Project) =>
    p.state === ProjectState.Agreed
      ? [{ to: [p.clientWallet, p.developerWallet], kind: 'Agreement', title: `Agreement locked: ${p.title}`, body: 'Both sides accepted. Next, deposit the full budget.', link: `/projects/${p.id}` }]
      : [],
  fundProject: (_a, p: Project) => [
    { to: [p.developerWallet], kind: 'Funding', title: `Escrow funded: ${p.title}`, body: 'The full budget is locked in the contract. Work can start.', link: `/projects/${p.id}` },
  ],
  submitFeatureCommit: ([, projectId], f: Feature, db) => {
    const p = db.projects.find((x) => x.id === projectId);
    if (!p) return [];
    const passed = f.state === FeatureState.Passed;
    return [{
      to: [p.clientWallet, p.developerWallet],
      kind: 'TestResult',
      title: passed ? `All checks passed: ${f.title}` : `A check failed: ${f.title}`,
      body: passed ? 'The client can approve payment or open a dispute during the review window.' : 'The feature stays unpaid. The developer can fix it and resubmit before the deadline.',
      link: `/projects/${p.id}/features/${f.id}`,
    }];
  },
  approveAndReleaseFeature: ([, projectId], f: Feature, db) => {
    const p = db.projects.find((x) => x.id === projectId);
    return p ? [{ to: [p.developerWallet, p.clientWallet], kind: 'Payment', title: `Payment released: ${f.title}`, body: `${f.price} ${p.tokenSymbol} was released to the developer.`, link: `/projects/${p.id}/features/${f.id}` }] : [];
  },
  openDispute: (_a, d: Dispute, db) => {
    const p = db.projects.find((x) => x.id === d.projectId);
    return p ? [
      { to: [p.reviewerWallet], kind: 'Dispute', title: `Dispute to review: ${d.featureTitle}`, body: `About the check "${d.checkName}". Decide within 7 days or the fallback rule applies.`, link: `/reviewer/disputes/${d.id}` },
      { to: [p.clientWallet, p.developerWallet], kind: 'Dispute', title: `Dispute opened: ${d.featureTitle}`, body: `About the check "${d.checkName}". Only this feature's funds are frozen.`, link: `/projects/${p.id}/features/${d.featureId}` },
    ] : [];
  },
  resolveDispute: (_a, d: Dispute, db) => {
    const p = db.projects.find((x) => x.id === d.projectId);
    return p ? [{ to: [p.clientWallet, p.developerWallet], kind: 'Decision', title: `Dispute decided: ${d.featureTitle}`, body: d.status === DisputeStatus.ResolvedPayDeveloper ? 'The reviewer decided the check was met; the developer was paid.' : 'The reviewer decided the check was not met; the client was refunded.', link: `/projects/${p.id}/features/${d.featureId}` }] : [];
  },
  proposeMutualCancel: (_a, p: Project) => [
    { to: [p.clientWallet, p.developerWallet], kind: 'EarlyCancel', title: `Offer to end early: ${p.title}`, body: 'Open the project to accept the split or make a different offer.', link: `/projects/${p.id}` },
  ],
  acceptMutualCancel: (_a, p: Project) => [
    { to: [p.clientWallet, p.developerWallet], kind: 'EarlyCancel', title: `Project ended early: ${p.title}`, body: 'Both sides agreed; the split was paid out.', link: `/projects/${p.id}` },
  ],
};
for (const [name, build] of Object.entries(MOCK_NOTICES)) {
  const key = name as keyof typeof mockApi;
  const original = mockApi[key] as (...args: any[]) => Promise<unknown>;
  (mockApi as Record<string, unknown>)[key] = async (...args: any[]) => {
    const result = await original(...args);
    const db = readDb();
    for (const n of build!(args, result, db)) pushNotice(db, n.to, args[0], n);
    writeDb(db);
    return result;
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type ProofPayApi = typeof mockApi;

/** The data layer every page uses: localStorage mock or the real backend (see config.ts). */
export const api: ProofPayApi = IS_BACKEND ? httpApi : mockApi;

export {
  DEFAULT_GRACE_PERIOD_DAYS,
  DEFAULT_REVIEW_WINDOW_DAYS,
  DEMO_WALLETS,
};
