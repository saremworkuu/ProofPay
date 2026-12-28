import { Router } from 'express';
import { ethers } from 'ethers';
import { prisma } from '../services/prisma';
import { isValidRepoUrl } from '../services/github';
import { AppError, asyncHandler } from '../middleware/errors';
import { requireAuth, signPurposeToken, verifyPurposeToken } from '../middleware/auth';
import { exchangeGithubCode, githubAuthorizeUrl, isGithubOAuthConfigured } from '../services/github-oauth';
import { requireRole } from '../middleware/roles';

export const usersRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function serializeProfile(user: {
  id: string;
  wallet: string;
  role: string;
  displayName: string;
  skills: string[];
  bio: string;
  githubUrl: string;
  githubLogin?: string | null;
  githubVerifiedAt?: Date | null;
  reviewerApproved: boolean;
  reviewerSpecialty: string | null;
  notifyEmail: string | null;
  emailEnabled: boolean;
  onSubmission: boolean;
  onTestResult: boolean;
  onReviewWindowEnding: boolean;
  onDisputeOpened: boolean;
  onPaymentReleased: boolean;
  onboarded: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: user.id,
    wallet: user.wallet,
    role: user.role,
    displayName: user.displayName,
    skills: user.skills,
    bio: user.bio,
    githubUrl: user.githubUrl,
    githubLogin: user.githubLogin ?? null,
    githubVerifiedAt: user.githubVerifiedAt ?? null,
    reviewerApproved: user.reviewerApproved,
    reviewerSpecialty: user.reviewerSpecialty,
    notifications: {
      email: user.notifyEmail ?? '',
      emailEnabled: user.emailEnabled,
      onSubmission: user.onSubmission,
      onTestResult: user.onTestResult,
      onReviewWindowEnding: user.onReviewWindowEnding,
      onDisputeOpened: user.onDisputeOpened,
      onPaymentReleased: user.onPaymentReleased,
    },
    onboarded: user.onboarded,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

usersRouter.put(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const existing = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
    });
    if (!existing) {
      throw new AppError(404, 'User not found.', 'NOT_FOUND');
    }

    const body = req.body ?? {};
    const data: Record<string, unknown> = {};

    if (typeof body.displayName === 'string') {
      const name = body.displayName.trim();
      if (name.length < 2 || name.length > 80) {
        throw new AppError(400, 'Display name must be between 2 and 80 characters.');
      }
      data.displayName = name;
    }

    if (typeof body.bio === 'string') {
      data.bio = body.bio.trim().slice(0, 600);
    }

    if (Array.isArray(body.skills)) {
      data.skills = body.skills
        .filter((s: unknown): s is string => typeof s === 'string')
        .map((s: string) => s.trim())
        .filter((s: string) => s.length > 0 && s.length <= 40)
        .slice(0, 20);
    }

    // Once GitHub is linked by signing in (FR-1.5), the link comes from GitHub, not from this form.
    if (typeof body.githubUrl === 'string' && !existing.githubLogin) {
      const trimmed = body.githubUrl.trim();
      if (trimmed && !isValidRepoUrl(trimmed)) {
        throw new AppError(400, 'GitHub link must be a valid https:// URL.');
      }
      data.githubUrl = trimmed;
    }

    // Users may choose client or developer during onboarding only; privileged roles require admin approval.
    if (typeof body.role === 'string') {
      if (body.role !== 'client' && body.role !== 'developer') {
        throw new AppError(403, 'You can only select client or developer during onboarding.');
      }
      if (existing.role === 'admin' || existing.role === 'reviewer') {
        throw new AppError(403, 'Reviewer and admin roles cannot be changed via profile update.');
      }
      if (existing.onboarded && existing.role !== body.role) {
        throw new AppError(409, 'Account role is already set after onboarding.');
      }
      data.role = body.role;
      data.onboarded = true;
    } else if (body.completeOnboarding === true) {
      data.onboarded = true;
    }

    if (body.notifications && typeof body.notifications === 'object') {
      const n = body.notifications as Record<string, unknown>;
      if (typeof n.email === 'string') {
        const email = n.email.trim();
        if (email && !EMAIL_RE.test(email)) {
          throw new AppError(400, 'Notification email address is invalid.');
        }
        data.notifyEmail = email || null;
      }
      if (typeof n.emailEnabled === 'boolean') data.emailEnabled = n.emailEnabled;
      if (typeof n.onSubmission === 'boolean') data.onSubmission = n.onSubmission;
      if (typeof n.onTestResult === 'boolean') data.onTestResult = n.onTestResult;
      if (typeof n.onReviewWindowEnding === 'boolean') {
        data.onReviewWindowEnding = n.onReviewWindowEnding;
      }
      if (typeof n.onDisputeOpened === 'boolean') data.onDisputeOpened = n.onDisputeOpened;
      if (typeof n.onPaymentReleased === 'boolean') data.onPaymentReleased = n.onPaymentReleased;
    }

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data,
    });

    res.json({ user: serializeProfile(updated) });
  })
);

usersRouter.get(
  '/reviewers',
  asyncHandler(async (_req, res) => {
    const reviewers = await prisma.user.findMany({
      where: { reviewerApproved: true },
      select: {
        id: true,
        wallet: true,
        displayName: true,
        reviewerSpecialty: true,
        bio: true,
        reviewerApproved: true,
      },
      orderBy: { displayName: 'asc' },
    });
    res.json({ reviewers });
  })
);

usersRouter.post(
  '/reviewers',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const rawWallet = typeof body.wallet === 'string' ? body.wallet.trim() : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const specialty =
      typeof body.specialty === 'string' ? body.specialty.trim().slice(0, 120) : null;

    if (!ethers.isAddress(rawWallet)) {
      throw new AppError(400, 'Provide a valid reviewer wallet address.');
    }

    const walletLower = rawWallet.toLowerCase();
    const fallbackName = `${ethers.getAddress(rawWallet).slice(0, 6)}...${ethers.getAddress(rawWallet).slice(-4)}`;

    const reviewer = await prisma.user.upsert({
      where: { wallet: walletLower },
      update: {
        role: 'reviewer',
        reviewerApproved: true,
        ...(displayName ? { displayName } : {}),
        reviewerSpecialty: specialty,
        onboarded: true,
      },
      create: {
        wallet: walletLower,
        role: 'reviewer',
        displayName: displayName || fallbackName,
        reviewerApproved: true,
        reviewerSpecialty: specialty,
        onboarded: true,
      },
      select: {
        id: true,
        wallet: true,
        role: true,
        displayName: true,
        reviewerApproved: true,
        reviewerSpecialty: true,
      },
    });

    res.status(201).json({ reviewer });
  })
);

usersRouter.patch(
  '/reviewers/:wallet',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const rawWallet = req.params.wallet?.trim() ?? '';
    if (!ethers.isAddress(rawWallet)) {
      throw new AppError(400, 'Invalid reviewer wallet address.');
    }
    const body = req.body ?? {};
    if (typeof body.approved !== 'boolean') {
      throw new AppError(400, 'approved boolean is required.');
    }

    const walletLower = rawWallet.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { wallet: walletLower } });
    if (!existing) {
      throw new AppError(404, 'Reviewer not found.');
    }
    if (existing.role === 'admin') {
      throw new AppError(400, 'Cannot modify an admin account via reviewer approval.');
    }

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        reviewerApproved: body.approved,
        ...(typeof body.specialty === 'string'
          ? { reviewerSpecialty: body.specialty.trim().slice(0, 120) || null }
          : {}),
      },
      select: {
        id: true,
        wallet: true,
        role: true,
        displayName: true,
        reviewerApproved: true,
        reviewerSpecialty: true,
      },
    });

    res.json({ reviewer: updated });
  })
);

usersRouter.get(
  '/settings/status',
  asyncHandler(async (_req, res) => {
    const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
    res.json({
      newProjectsPaused: settings?.newProjectsPaused ?? false,
      pauseReason: settings?.pauseReason ?? '',
    });
  })
);

usersRouter.get(
  '/settings',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const settings = await prisma.systemSettings.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1, newProjectsPaused: false, pauseReason: '' },
    });
    res.json({ settings });
  })
);

usersRouter.patch(
  '/settings',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    if (typeof body.newProjectsPaused !== 'boolean') {
      throw new AppError(400, 'newProjectsPaused boolean is required.');
    }
    const pauseReason =
      typeof body.pauseReason === 'string' ? body.pauseReason.trim().slice(0, 300) : '';

    // Admins can only pause or resume NEW project creation — never touch existing escrowed funds.
    const settings = await prisma.systemSettings.upsert({
      where: { id: 1 },
      update: {
        newProjectsPaused: body.newProjectsPaused,
        pauseReason: body.newProjectsPaused ? pauseReason : '',
        updatedByWallet: req.auth!.wallet,
      },
      create: {
        id: 1,
        newProjectsPaused: body.newProjectsPaused,
        pauseReason: body.newProjectsPaused ? pauseReason : '',
        updatedByWallet: req.auth!.wallet,
      },
    });

    res.json({ settings });
  })
);

/** Admin: every account, for the admin console. */
usersRouter.get(
  '/',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
    res.json({ users: users.map(serializeProfile) });
  })
);

// ---------------------------------------------------------------------------
// GitHub account link (SRS FR-1.5)
// ---------------------------------------------------------------------------

usersRouter.post(
  '/me/github/start',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!isGithubOAuthConfigured()) {
      throw new AppError(503, 'GitHub sign-in is not set up on this server.', 'GITHUB_NOT_CONFIGURED');
    }
    res.json({ authorizeUrl: githubAuthorizeUrl(signPurposeToken(req.auth!.userId, 'github-link')) });
  })
);

usersRouter.post(
  '/me/github/callback',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (!isGithubOAuthConfigured()) {
      throw new AppError(503, 'GitHub sign-in is not set up on this server.', 'GITHUB_NOT_CONFIGURED');
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const state = typeof req.body?.state === 'string' ? req.body.state.trim() : '';
    if (!code || code.length > 200) throw new AppError(400, 'Missing GitHub sign-in code.');
    // The state proves this sign-in was started by this same ProofPay user (CSRF protection).
    if (verifyPurposeToken(state, 'github-link') !== req.auth!.userId) {
      throw new AppError(400, 'This GitHub sign-in was not started from your account, or it expired. Try again.', 'GITHUB_STATE_INVALID');
    }
    let identity;
    try {
      identity = await exchangeGithubCode(code);
    } catch (err) {
      throw new AppError(502, err instanceof Error ? err.message : 'GitHub sign-in failed.', 'GITHUB_EXCHANGE_FAILED');
    }
    const other = await prisma.user.findUnique({ where: { githubId: identity.id } });
    if (other && other.id !== req.auth!.userId) {
      throw new AppError(409, 'This GitHub account is already linked to another ProofPay wallet.', 'GITHUB_ALREADY_LINKED');
    }
    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { githubId: identity.id, githubLogin: identity.login, githubUrl: identity.htmlUrl, githubVerifiedAt: new Date() },
    });
    res.json({ user: serializeProfile(updated) });
  })
);

usersRouter.delete(
  '/me/github',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { githubId: null, githubLogin: null, githubVerifiedAt: null, githubUrl: '' },
    });
    res.json({ user: serializeProfile(updated) });
  })
);

/**
 * SRS 6.3: delete the off-chain profile on request. Clears name, bio, skills,
 * GitHub link, email and notification settings, and the notification inbox.
 * Kept: the wallet and its role (needed to sign in and for open escrows), the
 * project agreements the other parties also hold, and the on-chain record,
 * which cannot be deleted from a blockchain.
 */
usersRouter.delete(
  '/me/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user) throw new AppError(404, 'User not found.', 'NOT_FOUND');
    const short = `${ethers.getAddress(user.wallet).slice(0, 6)}...${user.wallet.slice(-4)}`;
    const [updated, removed] = await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          displayName: short,
          bio: '',
          skills: [],
          githubUrl: '',
          githubId: null,
          githubLogin: null,
          githubVerifiedAt: null,
          reviewerSpecialty: null,
          notifyEmail: null,
          emailEnabled: false,
          onSubmission: true,
          onTestResult: true,
          onReviewWindowEnding: true,
          onDisputeOpened: true,
          onPaymentReleased: true,
        },
      }),
      prisma.notification.deleteMany({ where: { userId: user.id } }),
    ]);
    res.json({ user: serializeProfile(updated), notificationsDeleted: removed.count });
  })
);

/**
 * Public profile by wallet (FR-1.4, FR-8.3). Never includes notification
 * settings or email; those stay private to the owner (SRS 6.3).
 * Declared last so it cannot shadow /me, /reviewers or /settings.
 */
usersRouter.get(
  '/:wallet',
  asyncHandler(async (req, res) => {
    const raw = req.params.wallet?.trim() ?? '';
    if (!ethers.isAddress(raw)) throw new AppError(400, 'Invalid wallet address.');
    const user = await prisma.user.findUnique({ where: { wallet: raw.toLowerCase() } });
    if (!user) throw new AppError(404, 'No ProofPay profile for this wallet.', 'NOT_FOUND');
    const { notifications: _private, ...profile } = serializeProfile(user);
    res.json({ user: profile });
  })
);
