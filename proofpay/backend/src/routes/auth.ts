import crypto from 'crypto';
import { Router } from 'express';
import { ethers } from 'ethers';
import { prisma } from '../services/prisma';
import { AppError, asyncHandler } from '../middleware/errors';
import {
  requireAuth,
  signOAuthState,
  signSessionToken,
  verifyOAuthState,
} from '../middleware/auth';
import {
  buildGitHubAuthorizeUrl,
  exchangeGitHubCode,
  getGitHubOAuthConfig,
} from '../services/github';

export const authRouter = Router();

const NONCE_TTL_MS = 10 * 60 * 1000;

function toSafeUser(user: {
  id: string;
  wallet: string;
  role: string;
  displayName: string;
  skills: string[];
  bio: string;
  githubUrl: string;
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

authRouter.get(
  '/nonce',
  asyncHandler(async (req, res) => {
    const rawWallet = typeof req.query.wallet === 'string' ? req.query.wallet.trim() : '';
    if (!ethers.isAddress(rawWallet)) {
      throw new AppError(400, 'Please provide a valid wallet address.', 'INVALID_WALLET');
    }

    const checksummed = ethers.getAddress(rawWallet);
    const walletLower = checksummed.toLowerCase();
    const nonce = crypto.randomBytes(16).toString('hex');
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + NONCE_TTL_MS);

    const message = [
      'Sign in to ProofPay',
      '',
      'Approve this message to verify wallet ownership.',
      'This signature does not cost gas or move funds.',
      '',
      `Wallet: ${checksummed}`,
      `Nonce: ${nonce}`,
      `Issued At: ${issuedAt.toISOString()}`,
      `Expires At: ${expiresAt.toISOString()}`,
    ].join('\n');

    await prisma.authNonce.create({
      data: {
        wallet: walletLower,
        nonce,
        message,
        expiresAt,
      },
    });

    res.json({ wallet: checksummed, nonce, message, expiresAt });
  })
);

authRouter.post(
  '/verify',
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const rawWallet = typeof body.wallet === 'string' ? body.wallet.trim() : '';
    const nonce = typeof body.nonce === 'string' ? body.nonce.trim() : '';
    const signature = typeof body.signature === 'string' ? body.signature.trim() : '';

    if (!ethers.isAddress(rawWallet) || !nonce || !signature) {
      throw new AppError(
        400,
        'wallet, nonce, and signature are required.',
        'MISSING_AUTH_FIELDS'
      );
    }

    const walletLower = rawWallet.toLowerCase();
    const nonceRecord = await prisma.authNonce.findUnique({ where: { nonce } });

    if (!nonceRecord || nonceRecord.wallet !== walletLower) {
      throw new AppError(401, 'Invalid login challenge.', 'INVALID_NONCE');
    }
    if (nonceRecord.usedAt) {
      throw new AppError(401, 'This login challenge was already used.', 'NONCE_USED');
    }
    if (nonceRecord.expiresAt.getTime() <= Date.now()) {
      throw new AppError(401, 'This login challenge has expired.', 'NONCE_EXPIRED');
    }

    let recovered: string;
    try {
      recovered = ethers.verifyMessage(nonceRecord.message, signature).toLowerCase();
    } catch {
      throw new AppError(401, 'Invalid wallet signature.', 'INVALID_SIGNATURE');
    }

    if (recovered !== walletLower) {
      throw new AppError(401, 'Signature does not match the provided wallet.', 'SIGNER_MISMATCH');
    }

    // Consume nonce atomically so concurrent replays cannot both succeed.
    const consumed = await prisma.authNonce.updateMany({
      where: { id: nonceRecord.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) {
      throw new AppError(401, 'This login challenge was already used.', 'NONCE_USED');
    }

    const checksummed = ethers.getAddress(rawWallet);
    const shortLabel = `${checksummed.slice(0, 6)}...${checksummed.slice(-4)}`;

    // Admins are bootstrapped from ADMIN_WALLETS (comma-separated); nobody can self-promote.
    const isConfiguredAdmin = (process.env.ADMIN_WALLETS ?? '')
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean)
      .includes(walletLower);

    const user = await prisma.user.upsert({
      where: { wallet: walletLower },
      update: isConfiguredAdmin ? { role: 'admin', onboarded: true } : {},
      create: {
        wallet: walletLower,
        role: isConfiguredAdmin ? 'admin' : 'client',
        displayName: isConfiguredAdmin ? `Admin ${shortLabel}` : shortLabel,
        onboarded: isConfiguredAdmin,
      },
    });

    const token = signSessionToken({
      userId: user.id,
      wallet: user.wallet,
      role: user.role,
    });

    res.json({
      token,
      user: toSafeUser(user),
    });
  })
);

// ---------------------------------------------------------------------------
// FR-1.5: GitHub OAuth account linking
// ---------------------------------------------------------------------------

function resolveGitHubRedirectUri(requested?: unknown): string | undefined {
  const raw = typeof requested === 'string' ? requested.trim() : '';
  if (!raw) {
    const appUrl = process.env.APP_URL?.trim();
    return appUrl ? `${appUrl.replace(/\/+$/, '')}/profile` : undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AppError(400, 'Invalid GitHub redirect URI.');
  }
  const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (process.env.APP_URL?.trim()) {
    allowedOrigins.push(process.env.APP_URL.trim().replace(/\/+$/, ''));
  }
  if (!allowedOrigins.includes(parsed.origin)) {
    throw new AppError(400, 'GitHub redirect URI origin is not allowed.');
  }
  return parsed.toString();
}

authRouter.get(
  '/github/url',
  requireAuth,
  asyncHandler(async (req, res) => {
    const cfg = getGitHubOAuthConfig();
    if (!cfg) {
      throw new AppError(
        501,
        'GitHub OAuth is not configured on the server (set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET).',
        'GITHUB_OAUTH_NOT_CONFIGURED'
      );
    }
    const redirectUri = resolveGitHubRedirectUri(req.query.redirectUri);
    const state = signOAuthState(req.auth!.userId, crypto.randomBytes(16).toString('hex'));
    const url = buildGitHubAuthorizeUrl({
      clientId: cfg.clientId,
      state,
      redirectUri,
    });
    res.json({ url });
  })
);

authRouter.post(
  '/github/callback',
  requireAuth,
  asyncHandler(async (req, res) => {
    const cfg = getGitHubOAuthConfig();
    if (!cfg) {
      throw new AppError(
        501,
        'GitHub OAuth is not configured on the server.',
        'GITHUB_OAUTH_NOT_CONFIGURED'
      );
    }
    const body = req.body ?? {};
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const state = typeof body.state === 'string' ? body.state.trim() : '';
    if (!code || !state) {
      throw new AppError(400, 'code and state are required.');
    }

    const verified = verifyOAuthState(state);
    if (!verified || verified.userId !== req.auth!.userId) {
      throw new AppError(401, 'Invalid or expired GitHub link state.', 'INVALID_OAUTH_STATE');
    }

    const redirectUri = resolveGitHubRedirectUri(body.redirectUri);
    let ghUser: { login: string; htmlUrl: string };
    try {
      ghUser = await exchangeGitHubCode({
        clientId: cfg.clientId,
        clientSecret: cfg.clientSecret,
        code,
        redirectUri,
      });
    } catch (err) {
      throw new AppError(
        502,
        err instanceof Error ? err.message : 'Could not link GitHub account.',
        'GITHUB_OAUTH_FAILED'
      );
    }

    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { githubUrl: ghUser.htmlUrl },
    });

    res.json({
      user: toSafeUser(updated),
      github: { login: ghUser.login, url: ghUser.htmlUrl },
    });
  })
);

authRouter.delete(
  '/github',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { githubUrl: '' },
    });
    res.json({ user: toSafeUser(updated) });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
    });
    if (!user) {
      throw new AppError(404, 'User not found.', 'NOT_FOUND');
    }
    res.json({ user: toSafeUser(user) });
  })
);
