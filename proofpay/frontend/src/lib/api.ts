import { generateMockTxHash } from './contract';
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
  Dispute,
  DisputeStatus,
  Feature,
  FeatureState,
  Project,
  ProjectState,
  ProofPayDatabase,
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
    };

    feature.state = FeatureState.Disputed;
    feature.disputeId = dispute.id;
    db.disputes.unshift(dispute);
    project.updatedAt = new Date().toISOString();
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
    };
  },
};

export type ProofPayApi = typeof mockApi;

/** The data layer every page uses: localStorage mock or the real backend (see config.ts). */
export const api: ProofPayApi = IS_BACKEND ? httpApi : mockApi;

export {
  DEFAULT_GRACE_PERIOD_DAYS,
  DEFAULT_REVIEW_WINDOW_DAYS,
  DEMO_WALLETS,
};
