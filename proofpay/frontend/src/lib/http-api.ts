/**
 * Real-backend implementation of the `api` object (NEXT_PUBLIC_DATA_MODE=backend).
 *
 * Same method signatures as the localStorage mock in api.ts, so pages do not
 * change. Responses from the ProofPay backend are mapped onto the frontend
 * types here. When CHAIN_ENABLED, money actions are first sent as wallet
 * transactions and the backend verifies them on-chain before recording.
 */
import { API_URL, CHAIN_ENABLED, ESCROW_ADDRESS } from './config';
import {
  acceptProjectOnChain,
  approveAndReleaseOnChain,
  createProjectOnChain,
  fundProjectOnChain,
  mintTestTokens,
  openDisputeOnChain,
  readChainProjectState,
  reclaimOverdueOnChain,
  proposeMutualCancelOnChain,
  withdrawMutualCancelOnChain,
  acceptMutualCancelOnChain,
  releaseAfterWindowOnChain,
  requestDeadlineExtensionOnChain,
  respondDeadlineExtensionOnChain,
  resolveDisputeOnChain,
  setPausedOnChain,
  setReviewerApprovedOnChain,
  type ChainProjectState,
} from './escrow';
import { generateMockTxHash } from './contract';
import {
  AppNotification,
  ChainSettingsInfo,
  ChangeRequestNote,
  Dispute,
  DisputeStatus,
  Feature,
  FeatureState,
  NotificationSettings,
  Project,
  ProjectState,
  SessionState,
  SystemSettings,
  TestCheckSpec,
  TestReport,
  UserProfile,
  UserRole,
  WalletRecordSummary,
} from './types';

const TOKEN_KEY = 'proofpay_token_v1';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

function setToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

async function request<T = Json>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, `Cannot reach the ProofPay backend at ${API_URL}. Is it running?`);
  }
  const data = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    if (res.status === 401 && token) setToken(null);
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status}).`, data?.code);
  }
  return data as T;
}

async function getOrNull<T>(path: string): Promise<T | null> {
  try {
    return await request<T>('GET', path);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 403 || err.status === 401)) return null;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Mapping backend shapes -> frontend types
// ---------------------------------------------------------------------------

const NO_NOTIFICATIONS: NotificationSettings = {
  email: '',
  emailEnabled: false,
  onSubmission: false,
  onTestResult: false,
  onReviewWindowEnding: false,
  onDisputeOpened: false,
  onPaymentReleased: false,
};

const FEATURE_STATES: Record<string, FeatureState> = {
  Pending: FeatureState.Pending,
  SubmittedFailed: FeatureState.SubmittedFailed,
  Passed: FeatureState.Passed,
  Disputed: FeatureState.Disputed,
  Paid: FeatureState.Paid,
  Refunded: FeatureState.Refunded,
  Reclaimed: FeatureState.Reclaimed,
  Cancelled: FeatureState.Cancelled,
};

const DISPUTE_STATUSES: Record<string, DisputeStatus> = {
  Open: DisputeStatus.Open,
  ResolvedPayDeveloper: DisputeStatus.ResolvedPayDeveloper,
  ResolvedRefundClient: DisputeStatus.ResolvedRefundClient,
  ClosedByMutualCancel: DisputeStatus.ClosedByMutualCancel,
  TimedOutPayDeveloper: DisputeStatus.TimedOutPayDeveloper,
  TimedOutNoDecision: DisputeStatus.TimedOutNoDecision,
};

const iso = (v: unknown): string | undefined => (v ? new Date(v as string).toISOString() : undefined);

export function mapUser(u: Json): UserProfile {
  return {
    wallet: u.wallet,
    displayName: u.displayName ?? '',
    role: (u.role as UserRole) ?? UserRole.Developer,
    skills: u.skills ?? [],
    bio: u.bio ?? '',
    githubUrl: u.githubUrl ?? '',
    githubLogin: u.githubLogin ?? undefined,
    githubVerifiedAt: iso(u.githubVerifiedAt),
    onboarded: Boolean(u.onboarded),
    reviewerApproved: Boolean(u.reviewerApproved),
    reviewerSpecialty: u.reviewerSpecialty ?? undefined,
    notifications: u.notifications ?? NO_NOTIFICATIONS,
    joinedAt: iso(u.createdAt) ?? new Date().toISOString(),
  };
}

function mapReport(r: Json, checks: TestCheckSpec[]): TestReport {
  // Runner reports store { checks, reportHash, ... }; older rows stored a bare array.
  const raw: Json[] = Array.isArray(r.checksJson) ? r.checksJson : (r.checksJson?.checks ?? []);
  return {
    id: r.id,
    featureId: r.featureId,
    commitHash: r.commitHash,
    branch: r.checksJson?.resolvedCommit ?? '',
    executedAt: iso(r.executedAt)!,
    overallPassed: Boolean(r.overallPassed),
    totalDurationMs: r.totalDurationMs ?? 0,
    runnerSignature: r.attesterSignature ?? '',
    reportHash: r.reportHash ?? r.checksJson?.reportHash ?? undefined,
    reportUri: r.reportUri ?? undefined,
    checks: raw.map((c) => ({
      checkId: checks.find((s) => s.name === c.name)?.id ?? c.name,
      name: c.name,
      passed: Boolean(c.passed),
      durationMs: c.durationMs ?? 0,
      summary: c.passed ? 'Passed' : c.timedOut ? 'Timed out' : 'Failed',
      logOutput: c.log ?? '',
    })),
  };
}

export function mapFeature(f: Json, projectId: string): Feature {
  const checks: TestCheckSpec[] = (f.checks ?? []).map((c: Json) => ({
    id: c.id,
    name: c.name,
    description: c.description ?? '',
    command: c.command ?? '',
  }));
  const openDispute = (f.disputes ?? []).find((d: Json) => d.status === 'Open') ?? f.disputes?.[0];
  return {
    id: f.id,
    projectId,
    order: f.order,
    title: f.title,
    description: f.description,
    price: Number(f.price),
    deadline: iso(f.deadline)!,
    state: FEATURE_STATES[f.state] ?? FeatureState.Pending,
    checks,
    submittedRepoUrl: f.submittedRepoUrl ?? undefined,
    submittedCommit: f.submittedCommit ?? undefined,
    submittedAt: iso(f.submittedAt),
    reviewWindowEndsAt: iso(f.reviewWindowEndsAt),
    latestReport: f.reports?.[0] ? mapReport(f.reports[0], checks) : undefined,
    disputeId: openDispute?.id,
    settlementTxHash: f.settlementTxHash ?? undefined,
    settledAt: iso(f.settledAt),
    specHash: f.specHash,
    extensionRequest: f.extensionRequestedDeadline
      ? {
          newDeadline: iso(f.extensionRequestedDeadline)!,
          reason: f.extensionReason ?? undefined,
          requestedAt: iso(f.extensionRequestedAt) ?? iso(f.updatedAt)!,
        }
      : null,
  };
}

export function mapProject(p: Json): Project {
  return {
    id: p.id,
    title: p.title,
    summary: p.summary,
    repoUrl: p.repoUrl,
    tokenSymbol: p.tokenSymbol ?? 'tUSDC',
    networkName: p.networkName ?? 'Sepolia Testnet',
    contractAddress: p.contractAddress ?? ESCROW_ADDRESS,
    state: (p.state as ProjectState) ?? ProjectState.Draft,
    clientWallet: p.client?.wallet ?? '',
    developerWallet: p.developer?.wallet ?? '',
    reviewerWallet: p.reviewer?.wallet ?? '',
    reviewWindowDays: p.reviewWindowDays,
    gracePeriodDays: p.gracePeriodDays,
    clientAccepted: Boolean(p.clientAccepted),
    developerAccepted: Boolean(p.developerAccepted),
    fundedAt: iso(p.fundedAt),
    fundingTxHash: p.fundingTxHash ?? undefined,
    budget: Number(p.budget),
    lockedAmount: Number(p.lockedAmount ?? 0),
    createdAt: iso(p.createdAt)!,
    updatedAt: iso(p.updatedAt)!,
    features: (p.features ?? []).map((f: Json) => mapFeature(f, p.id)),
    changeRequests: (p.changeRequests ?? []).map(
      (c: Json): ChangeRequestNote => ({
        id: c.id,
        authorWallet: c.author?.wallet ?? '',
        authorName: c.author?.displayName ?? '',
        message: c.message,
        createdAt: iso(c.createdAt)!,
      })
    ),
    onChainProjectId: p.onChainProjectId ?? undefined,
    platformFeeBps: Number(p.platformFeeBps ?? 0),
    disputeFeeBps: Number(p.disputeFeeBps ?? 0),
    cancelProposal: p.cancelProposal
      ? {
          proposedBy: p.cancelProposal.proposedBy,
          developerAmount: Number(p.cancelProposal.developerAmount),
          lockedAmount: Number(p.cancelProposal.lockedAmount ?? 0),
          proposedAt: iso(p.cancelProposal.proposedAt)!,
          acceptedAt: iso(p.cancelProposal.acceptedAt),
          txHash: p.cancelProposal.txHash ?? undefined,
        }
      : null,
  };
}

function mapDispute(d: Json): Dispute {
  const checks: Json[] = d.feature?.checks ?? [];
  return {
    id: d.id,
    projectId: d.projectId,
    projectTitle: d.project?.title ?? '',
    featureId: d.featureId,
    featureTitle: d.feature?.title ?? '',
    featurePrice: Number(d.feature?.price ?? 0),
    tokenSymbol: d.project?.tokenSymbol ?? 'tUSDC',
    checkId: checks.find((c) => c.name === d.checkName)?.id ?? d.checkName,
    checkName: d.checkName,
    openedByWallet: d.openedBy?.wallet ?? '',
    openedByName: d.openedBy?.displayName ?? '',
    reviewerWallet: d.reviewer?.wallet ?? '',
    reason: d.reason,
    evidenceUrl: d.evidenceUrl ?? undefined,
    status: DISPUTE_STATUSES[d.status] ?? DisputeStatus.Open,
    resolutionNote: d.resolutionNote ?? undefined,
    resolutionTxHash: d.resolutionTxHash ?? undefined,
    createdAt: iso(d.createdAt)!,
    resolvedAt: iso(d.resolvedAt),
    reviewerDeadline: iso(d.reviewerDeadline),
    feeAmount: Number(d.feeAmount ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadProject(projectId: string): Promise<Project> {
  const data = await request<{ project: Json }>('GET', `/api/projects/${encodeURIComponent(projectId)}`);
  return mapProject(data.project);
}

function findFeature(project: Project, featureId: string): Feature {
  const f = project.features.find((x) => x.id === featureId);
  if (!f) throw new Error('Feature not found.');
  return f;
}

function requireChainId(project: Project): string {
  if (!project.onChainProjectId) {
    throw new Error('This project is not registered on-chain yet.');
  }
  return project.onChainProjectId;
}

async function currentUser(): Promise<UserProfile | null> {
  if (!getToken()) return null;
  const data = await getOrNull<{ user: Json }>('/api/auth/me');
  return data ? mapUser(data.user) : null;
}

// ---------------------------------------------------------------------------
// The API
// ---------------------------------------------------------------------------

export const httpApi = {
  // ----- sign-in (backend issues the nonce and the exact message to sign) -----

  async getLoginChallenge(wallet: string): Promise<{ message: string; nonce: string }> {
    const data = await request<{ message: string; nonce: string }>(
      'GET',
      `/api/auth/nonce?wallet=${encodeURIComponent(wallet)}`
    );
    return { message: data.message, nonce: data.nonce };
  },

  async completeLogin(session: SessionState): Promise<UserProfile | null> {
    if (!session.wallet || !session.signature || !session.loginNonce) {
      throw new Error('Sign-in is missing its signature. Please try again.');
    }
    const data = await request<{ token: string; user: Json }>('POST', '/api/auth/verify', {
      wallet: session.wallet,
      nonce: session.loginNonce,
      signature: session.signature,
    });
    setToken(data.token);
    return mapUser(data.user);
  },

  hasSession(): boolean {
    return Boolean(getToken());
  },

  signOut(): void {
    setToken(null);
  },

  // ----- settings & admin -----

  async getSettings(): Promise<SystemSettings> {
    const data = await request<{ newProjectsPaused: boolean; pauseReason: string }>(
      'GET',
      '/api/users/settings/status'
    );
    return { newProjectsPaused: data.newProjectsPaused, pauseReason: data.pauseReason, updatedAt: '', updatedBy: '' };
  },

  async setNewProjectsPaused(actorWallet: string, paused: boolean, reason: string): Promise<SystemSettings> {
    if (CHAIN_ENABLED) await setPausedOnChain(actorWallet, paused);
    const data = await request<{ settings: Json }>('PATCH', '/api/users/settings', {
      newProjectsPaused: paused,
      pauseReason: reason,
    });
    return {
      newProjectsPaused: data.settings.newProjectsPaused,
      pauseReason: data.settings.pauseReason,
      updatedAt: iso(data.settings.updatedAt) ?? '',
      updatedBy: data.settings.updatedByWallet ?? '',
    };
  },

  async getAllUsers(): Promise<UserProfile[]> {
    const me = await currentUser();
    if (me?.role === UserRole.Admin) {
      const data = await request<{ users: Json[] }>('GET', '/api/users');
      return data.users.map(mapUser);
    }
    // Non-admins: the people on projects they can see (names come with projects).
    if (!me) return [];
    const data = await request<{ projects: Json[] }>('GET', '/api/projects');
    const byWallet = new Map<string, UserProfile>([[me.wallet.toLowerCase(), me]]);
    for (const p of data.projects) {
      for (const [person, role] of [
        [p.client, UserRole.Client],
        [p.developer, UserRole.Developer],
        [p.reviewer, UserRole.Reviewer],
      ] as const) {
        if (person?.wallet && !byWallet.has(person.wallet.toLowerCase())) {
          byWallet.set(person.wallet.toLowerCase(), mapUser({ ...person, role, onboarded: true }));
        }
      }
    }
    return [...byWallet.values()];
  },

  async getReviewers(): Promise<UserProfile[]> {
    const me = await currentUser();
    if (me?.role === UserRole.Admin) {
      const data = await request<{ users: Json[] }>('GET', '/api/users');
      return data.users.map(mapUser).filter((u) => u.role === UserRole.Reviewer);
    }
    return httpApi.getApprovedReviewers();
  },

  async getApprovedReviewers(): Promise<UserProfile[]> {
    const data = await request<{ reviewers: Json[] }>('GET', '/api/users/reviewers');
    return data.reviewers.map((r) => mapUser({ ...r, role: 'reviewer', onboarded: true }));
  },

  async setReviewerApproval(actorWallet: string, reviewerWallet: string, approved: boolean): Promise<UserProfile> {
    // Reviewer approval lives on-chain too: createProject rejects unapproved reviewers.
    if (CHAIN_ENABLED) await setReviewerApprovedOnChain(actorWallet, reviewerWallet, approved);
    const data = await request<{ reviewer: Json }>('PATCH', `/api/users/reviewers/${reviewerWallet}`, { approved });
    return mapUser({ ...data.reviewer, onboarded: true });
  },

  async addReviewer(
    actorWallet: string,
    input: { wallet: string; displayName: string; specialty: string }
  ): Promise<UserProfile> {
    if (CHAIN_ENABLED) await setReviewerApprovedOnChain(actorWallet, input.wallet.trim(), true);
    const data = await request<{ reviewer: Json }>('POST', '/api/users/reviewers', {
      wallet: input.wallet.trim(),
      displayName: input.displayName.trim(),
      specialty: input.specialty.trim(),
    });
    return mapUser(data.reviewer);
  },

  // ----- profiles -----

  async getUser(wallet: string): Promise<UserProfile | null> {
    const me = await currentUser();
    if (me && me.wallet.toLowerCase() === wallet.toLowerCase()) return me;
    const data = await getOrNull<{ user: Json }>(`/api/users/${encodeURIComponent(wallet)}`);
    return data ? mapUser(data.user) : null;
  },

  async upsertProfile(
    _wallet: string,
    data: Partial<UserProfile> & { displayName: string; role: UserRole }
  ): Promise<UserProfile> {
    const me = await currentUser();
    const body: Record<string, unknown> = {
      displayName: data.displayName,
      completeOnboarding: true,
    };
    // Only client/developer can be self-selected, and only before onboarding.
    if (
      (data.role === UserRole.Client || data.role === UserRole.Developer) &&
      (!me?.onboarded || me.role === data.role)
    ) {
      body.role = data.role;
    }
    if (data.skills) body.skills = data.skills;
    if (data.bio !== undefined) body.bio = data.bio;
    if (data.githubUrl !== undefined) body.githubUrl = data.githubUrl;
    if (data.notifications) body.notifications = data.notifications;
    const res = await request<{ user: Json }>('PUT', '/api/users/me', body);
    return mapUser(res.user);
  },

  // ----- GitHub link (FR-1.5) and profile deletion (SRS 6.3) -----

  /** Returns the github.com URL to send the browser to. */
  async startGithubLink(): Promise<string> {
    const res = await request<{ authorizeUrl: string }>('POST', '/api/users/me/github/start', {});
    return res.authorizeUrl;
  },

  async completeGithubLink(code: string, state: string): Promise<UserProfile> {
    const res = await request<{ user: Json }>('POST', '/api/users/me/github/callback', { code, state });
    return mapUser(res.user);
  },

  async unlinkGithub(_wallet: string): Promise<UserProfile> {
    const res = await request<{ user: Json }>('DELETE', '/api/users/me/github');
    return mapUser(res.user);
  },

  async deleteProfileData(_wallet: string): Promise<UserProfile> {
    const res = await request<{ user: Json }>('DELETE', '/api/users/me/profile');
    return mapUser(res.user);
  },

  // ----- projects -----

  async getProjectsForUser(_wallet?: string | null): Promise<Project[]> {
    if (!getToken()) return [];
    const data = await request<{ projects: Json[] }>('GET', '/api/projects');
    return data.projects.map(mapProject);
  },

  async getAllProjects(): Promise<Project[]> {
    return httpApi.getProjectsForUser();
  },

  async getProjectById(projectId: string): Promise<Project | null> {
    const data = await getOrNull<{ project: Json }>(`/api/projects/${encodeURIComponent(projectId)}`);
    return data ? mapProject(data.project) : null;
  },

  async createProject(
    _clientWallet: string,
    input: {
      title: string;
      summary: string;
      repoUrl: string;
      developerWallet: string;
      reviewerWallet: string;
      reviewWindowDays?: number;
      budget?: number;
      features: Array<{ title: string; description: string; price: number; deadline: string; checks: TestCheckSpec[] }>;
    }
  ): Promise<Project> {
    const featureSum = input.features.reduce((s, f) => s + Number(f.price || 0), 0);
    const data = await request<{ project: Json }>('POST', '/api/projects', {
      title: input.title,
      summary: input.summary,
      repoUrl: input.repoUrl,
      developerWallet: input.developerWallet,
      reviewerWallet: input.reviewerWallet,
      reviewWindowDays: input.reviewWindowDays ?? 5,
      budget: String(input.budget ?? featureSum),
      features: input.features.map(featureBody),
    });
    return mapProject(data.project);
  },

  async updateDraftFeatures(
    _actorWallet: string,
    projectId: string,
    features: Feature[],
    budget?: number
  ): Promise<Project> {
    const featureSum = features.reduce((s, f) => s + Number(f.price || 0), 0);
    const data = await request<{ project: Json }>('PUT', `/api/projects/${projectId}/features`, {
      budget: String(budget ?? featureSum),
      features: features.map(featureBody),
    });
    return mapProject(data.project);
  },

  async acceptProject(_actorWallet: string, projectId: string): Promise<Project> {
    const data = await request<{ project: Json }>('POST', `/api/projects/${projectId}/accept`);
    return mapProject(data.project);
  },

  async requestProjectChanges(_actorWallet: string, projectId: string, message: string): Promise<Project> {
    const data = await request<{ project: Json }>('POST', `/api/projects/${projectId}/request-changes`, { message });
    return mapProject(data.project);
  },

  async declineProject(_actorWallet: string, projectId: string): Promise<Project> {
    const data = await request<{ project: Json }>('POST', `/api/projects/${projectId}/decline`);
    return mapProject(data.project);
  },

  // ----- on-chain agreement steps (no-ops in mock mode) -----

  /** Where an Agreed project stands on-chain. */
  async getChainStatus(project: Project): Promise<{ enabled: boolean; onChainState: ChainProjectState | null }> {
    if (!CHAIN_ENABLED) return { enabled: false, onChainState: null };
    if (!project.onChainProjectId) return { enabled: true, onChainState: null };
    return { enabled: true, onChainState: await readChainProjectState(project.onChainProjectId) };
  },

  /** Client: put the locked agreement on-chain (createProject), then link it. */
  async registerOnChain(actorWallet: string, projectId: string): Promise<Project> {
    const project = await loadProject(projectId);
    const { txHash, onChainProjectId } = await createProjectOnChain(actorWallet, {
      developer: project.developerWallet,
      reviewer: project.reviewerWallet,
      budget: project.budget ?? project.features.reduce((s, f) => s + f.price, 0),
      reviewWindowDays: project.reviewWindowDays,
      features: project.features.map((f) => {
        if (!f.specHash) throw new Error(`Feature ${f.order} has no agreement fingerprint.`);
        return { price: f.price, deadline: f.deadline, specHash: f.specHash };
      }),
    });
    const data = await request<{ project: Json }>('POST', `/api/projects/${projectId}/link-chain`, {
      onChainProjectId,
      txHash,
    });
    return mapProject(data.project);
  },

  /** Developer: confirm the registered agreement on-chain (acceptProject). */
  async confirmOnChain(actorWallet: string, projectId: string): Promise<void> {
    const project = await loadProject(projectId);
    await acceptProjectOnChain(actorWallet, requireChainId(project));
  },

  async mintTestTokens(actorWallet: string): Promise<string> {
    if (!CHAIN_ENABLED) throw new Error('Test tokens are only needed when a testnet contract is configured.');
    return mintTestTokens(actorWallet);
  },

  // ----- funding, work, settlement -----

  async fundProject(actorWallet: string, projectId: string): Promise<Project> {
    const project = await loadProject(projectId);
    const budget = project.budget ?? project.features.reduce((s, f) => s + f.price, 0);
    let fundingTxHash: string;
    if (CHAIN_ENABLED) {
      const chainId = requireChainId(project);
      const state = await readChainProjectState(chainId);
      if (state === 'Draft') {
        throw new Error('Waiting for the developer to confirm the agreement on-chain before funding.');
      }
      fundingTxHash = await fundProjectOnChain(actorWallet, chainId, budget);
    } else {
      // Backend without a contract: demo funding, clearly not a real transaction.
      fundingTxHash = generateMockTxHash(`fund-${projectId}`);
    }
    const data = await request<{ project: Json }>('POST', `/api/projects/${projectId}/fund`, {
      fundingTxHash,
      lockedAmount: String(budget),
      ...(project.onChainProjectId ? { onChainProjectId: project.onChainProjectId } : {}),
    });
    return mapProject(data.project);
  },

  async submitFeatureCommit(
    _actorWallet: string,
    projectId: string,
    featureId: string,
    commitHash: string,
    _simulateResult: 'pass' | 'fail' = 'pass',
    repoUrl?: string
  ): Promise<Feature> {
    const project = await loadProject(projectId);
    // The real runner decides pass/fail; there is nothing to simulate here.
    await request('POST', `/api/projects/${projectId}/features/${featureId}/submit`, {
      repoUrl: (repoUrl ?? project.repoUrl).trim(),
      commitHash: commitHash.trim(),
    });
    return findFeature(await loadProject(projectId), featureId);
  },

  async approveAndReleaseFeature(actorWallet: string, projectId: string, featureId: string): Promise<Feature> {
    const project = await loadProject(projectId);
    const feature = findFeature(project, featureId);
    let txHash: string | undefined;
    if (CHAIN_ENABLED) {
      const chainId = requireChainId(project);
      const isClient = project.clientWallet.toLowerCase() === actorWallet.toLowerCase();
      txHash = isClient
        ? await approveAndReleaseOnChain(actorWallet, chainId, feature.order - 1)
        : await releaseAfterWindowOnChain(actorWallet, chainId, feature.order - 1);
    }
    await request('POST', `/api/projects/${projectId}/features/${featureId}/release`, txHash ? { txHash } : {});
    return findFeature(await loadProject(projectId), featureId);
  },

  async fastForwardReviewWindow(_projectId: string, _featureId: string): Promise<Feature> {
    throw new Error('The review window runs on real time with the backend; it cannot be skipped.');
  },

  async reclaimOverdueFeature(actorWallet: string, projectId: string, featureId: string): Promise<Feature> {
    const project = await loadProject(projectId);
    const feature = findFeature(project, featureId);
    const txHash = CHAIN_ENABLED
      ? await reclaimOverdueOnChain(actorWallet, requireChainId(project), feature.order - 1)
      : undefined;
    await request('POST', `/api/projects/${projectId}/features/${featureId}/reclaim`, txHash ? { txHash } : {});
    return findFeature(await loadProject(projectId), featureId);
  },

  // ----- mutual early cancel (FR-6.3) -----

  async proposeMutualCancel(actorWallet: string, projectId: string, developerAmount: number): Promise<Project> {
    const project = await loadProject(projectId);
    const txHash = CHAIN_ENABLED
      ? await proposeMutualCancelOnChain(actorWallet, requireChainId(project), developerAmount)
      : undefined;
    await request('POST', `/api/projects/${projectId}/mutual-cancel`, { developerAmount: String(developerAmount), txHash });
    return loadProject(projectId);
  },

  async withdrawMutualCancel(actorWallet: string, projectId: string): Promise<Project> {
    const project = await loadProject(projectId);
    const txHash = CHAIN_ENABLED ? await withdrawMutualCancelOnChain(actorWallet, requireChainId(project)) : undefined;
    await request('POST', `/api/projects/${projectId}/mutual-cancel/withdraw`, txHash ? { txHash } : {});
    return loadProject(projectId);
  },

  async acceptMutualCancel(actorWallet: string, projectId: string): Promise<Project> {
    const project = await loadProject(projectId);
    const offer = project.cancelProposal;
    if (!offer || offer.acceptedAt) throw new Error('There is no open offer to accept.');
    const txHash = CHAIN_ENABLED
      ? await acceptMutualCancelOnChain(actorWallet, requireChainId(project), offer.developerAmount)
      : undefined;
    await request('POST', `/api/projects/${projectId}/mutual-cancel/accept`, txHash ? { txHash } : {});
    return loadProject(projectId);
  },

  // ----- notifications (FR-9.1) -----

  async getNotifications(_wallet: string): Promise<{ notifications: AppNotification[]; unread: number }> {
    const data = await request<{ notifications: Json[]; unread: number }>('GET', '/api/notifications');
    return {
      unread: data.unread,
      notifications: data.notifications.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        link: n.link,
        createdAt: iso(n.createdAt)!,
        read: Boolean(n.readAt),
        emailed: Boolean(n.emailed),
      })),
    };
  },

  async markNotificationsRead(_wallet: string, ids: string[] | 'all'): Promise<void> {
    await request('POST', '/api/notifications/read', ids === 'all' ? { all: true } : { ids });
  },

  /** FR-7.7 fallback. The backend relays applyReviewerTimeout (anyone may call it on-chain). */
  async applyDisputeTimeout(_actorWallet: string, disputeId: string): Promise<Dispute> {
    await request('POST', `/api/disputes/${encodeURIComponent(disputeId)}/timeout`, {});
    const dispute = await httpApi.getDisputeById(disputeId);
    if (!dispute) throw new Error('Dispute not found.');
    return dispute;
  },

  // ----- disputes -----

  async openDispute(
    actorWallet: string,
    projectId: string,
    featureId: string,
    input: { checkId: string; reason: string; evidenceUrl?: string }
  ): Promise<Dispute> {
    const project = await loadProject(projectId);
    const feature = findFeature(project, featureId);
    const check = feature.checks.find((c) => c.id === input.checkId);
    if (!check) throw new Error('Please choose one named automated check to dispute.');
    const isClient = project.clientWallet.toLowerCase() === actorWallet.toLowerCase();
    const txHash = CHAIN_ENABLED
      ? await openDisputeOnChain(
          actorWallet,
          requireChainId(project),
          feature.order - 1,
          check.name,
          isClient ? { featurePrice: feature.price } : undefined
        )
      : undefined;
    const data = await request<{ dispute: Json }>('POST', '/api/disputes', {
      projectId,
      featureId,
      checkName: check.name,
      reason: input.reason,
      evidenceUrl: input.evidenceUrl || undefined,
      ...(txHash ? { txHash } : {}),
    });
    return mapDispute({
      ...data.dispute,
      project: { title: project.title, tokenSymbol: project.tokenSymbol },
      feature: { title: feature.title, price: feature.price, checks: feature.checks },
      openedBy: { wallet: actorWallet },
      reviewer: { wallet: project.reviewerWallet },
    });
  },

  // ----- deadline extension (FR-6.4) -----

  async requestDeadlineExtension(
    actorWallet: string,
    projectId: string,
    featureId: string,
    newDeadline: string,
    reason: string
  ): Promise<Feature> {
    const project = await loadProject(projectId);
    const feature = findFeature(project, featureId);
    const seconds = Math.floor(new Date(newDeadline).getTime() / 1000);
    const txHash = CHAIN_ENABLED
      ? await requestDeadlineExtensionOnChain(actorWallet, requireChainId(project), feature.order - 1, seconds)
      : undefined;
    const data = await request<{ feature: Json }>(
      'POST',
      `/api/projects/${encodeURIComponent(projectId)}/features/${encodeURIComponent(featureId)}/extension`,
      { newDeadline: new Date(seconds * 1000).toISOString(), reason, ...(txHash ? { txHash } : {}) }
    );
    return mapFeature(data.feature, projectId);
  },

  async respondDeadlineExtension(
    actorWallet: string,
    projectId: string,
    featureId: string,
    accept: boolean
  ): Promise<Feature> {
    const project = await loadProject(projectId);
    const feature = findFeature(project, featureId);
    if (!feature.extensionRequest) throw new Error('There is no open request for more time.');
    const seconds = Math.floor(new Date(feature.extensionRequest.newDeadline).getTime() / 1000);
    const txHash = CHAIN_ENABLED
      ? await respondDeadlineExtensionOnChain(actorWallet, requireChainId(project), feature.order - 1, seconds, accept)
      : undefined;
    const data = await request<{ feature: Json }>(
      'POST',
      `/api/projects/${encodeURIComponent(projectId)}/features/${encodeURIComponent(featureId)}/extension/respond`,
      { accept, ...(txHash ? { txHash } : {}) }
    );
    return mapFeature(data.feature, projectId);
  },

  // ----- fees, attester and stored reports (NFR-9, SRS 3, SRS 9) -----

  async getChainSettings(): Promise<ChainSettingsInfo> {
    const data = await request<{ settings: ChainSettingsInfo }>('GET', '/api/settings/chain');
    return data.settings;
  },

  async getStoredReport(reportHash: string): Promise<{ reportUri: string | null; report: Record<string, unknown> }> {
    return request('GET', `/api/reports/${encodeURIComponent(reportHash)}`);
  },

  async getDisputes(): Promise<Dispute[]> {
    const me = await currentUser();
    if (!me || (me.role !== UserRole.Reviewer && me.role !== UserRole.Admin)) return [];
    const data = await request<{ disputes: Json[] }>('GET', '/api/disputes');
    return data.disputes.map(mapDispute);
  },

  async getDisputeById(disputeId: string): Promise<Dispute | null> {
    const data = await getOrNull<{ dispute: Json }>(`/api/disputes/${encodeURIComponent(disputeId)}`);
    return data ? mapDispute(data.dispute) : null;
  },

  async resolveDispute(
    reviewerWallet: string,
    disputeId: string,
    decision: 'pay_developer' | 'refund_client',
    note: string
  ): Promise<Dispute> {
    let txHash: string | undefined;
    if (CHAIN_ENABLED) {
      const dispute = await httpApi.getDisputeById(disputeId);
      if (!dispute) throw new Error('Dispute not found.');
      const project = await loadProject(dispute.projectId);
      const feature = findFeature(project, dispute.featureId);
      txHash = await resolveDisputeOnChain(
        reviewerWallet,
        requireChainId(project),
        feature.order - 1,
        decision === 'pay_developer'
      );
    }
    await request('POST', `/api/disputes/${disputeId}/resolve`, {
      decision,
      resolutionNote: note,
      ...(txHash ? { txHash } : {}),
    });
    const updated = await httpApi.getDisputeById(disputeId);
    if (!updated) throw new Error('Dispute not found after resolving.');
    return updated;
  },

  // ----- public record -----

  async getPublicRecord(wallet: string): Promise<WalletRecordSummary | null> {
    const data = await getOrNull<Json>(`/api/records/${encodeURIComponent(wallet)}`);
    if (!data) return null;
    const s = data.summary ?? {};
    const history: WalletRecordSummary['history'] = (data.history ?? []).map((h: Json, i: number) => ({
      id: `${h.reference}-${i}`,
      escrowRef: String(h.reference ?? '').split(' · ')[0],
      milestoneNumber: Number(String(h.reference ?? '').match(/#(\d+)$/)?.[1] ?? 0),
      amount: Number(h.amount),
      tokenSymbol: h.tokenSymbol ?? 'tUSDC',
      state: FEATURE_STATES[h.status] ?? FeatureState.Paid,
      settledAt: iso(h.settledAt) ?? '',
      txHash: h.txHash ?? '',
      role: h.role as UserRole,
    }));
    const sum = (state: FeatureState) =>
      history.filter((h) => h.state === state).reduce((t, h) => t + h.amount, 0);
    const profile = mapUser({
      wallet: data.wallet,
      displayName: data.profile?.displayName ?? `${data.wallet.slice(0, 6)}…${data.wallet.slice(-4)}`,
      role: data.profile?.role ?? 'developer',
      skills: data.profile?.skills ?? [],
      githubLogin: data.profile?.githubLogin ?? undefined,
      reviewerApproved: data.profile?.reviewerApproved,
      createdAt: data.profile?.memberSince,
      onboarded: data.found,
    });
    return {
      profile,
      onChain: data.onChain ?? null,
      endedEarly: (data.endedEarly ?? []).map((e: Json) => ({
        reference: e.reference,
        role: e.role,
        developerAmount: Number(e.developerAmount),
        clientAmount: e.clientAmount === null ? null : Number(e.clientAmount),
        tokenSymbol: e.tokenSymbol ?? 'tUSDC',
        endedAt: iso(e.endedAt)!,
        txHash: e.txHash ?? undefined,
      })),
      reviewer: data.reviewer
        ? {
            summary: data.reviewer.summary,
            decisions: (data.reviewer.decisions ?? []).map((d: Json) => ({
              reference: d.reference,
              outcome: d.outcome,
              openedAt: iso(d.openedAt)!,
              decidedAt: iso(d.decidedAt),
              daysToDecide: d.daysToDecide ?? null,
              txHash: d.txHash ?? undefined,
            })),
          }
        : null,
      projectsCompleted: s.projectsCompleted ?? 0,
      projectsActive: s.projectsActive ?? 0,
      featuresPaid: s.paidCount ?? 0,
      featuresRefunded: s.refundedCount ?? 0,
      featuresReclaimed: s.reclaimedCount ?? 0,
      disputesWon: s.disputesWon ?? 0,
      disputesLost: s.disputesLost ?? 0,
      totalValueSettled: sum(FeatureState.Paid),
      totalValueRefunded: sum(FeatureState.Refunded) + sum(FeatureState.Reclaimed),
      tokenSymbol: history[0]?.tokenSymbol ?? 'tUSDC',
      onTimeDeliveryRate: s.onTimeRate ?? 100,
      history,
    };
  },
};

function featureBody(f: { title: string; description: string; price: number; deadline: string; checks: TestCheckSpec[] }) {
  return {
    title: f.title,
    description: f.description,
    price: String(f.price),
    deadline: new Date(f.deadline).toISOString(),
    checks: f.checks.map((c) => ({ name: c.name, description: c.description, command: c.command })),
  };
}
