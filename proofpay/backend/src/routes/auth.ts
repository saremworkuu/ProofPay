import crypto from 'crypto';
import { Router } from 'express';
import { ethers } from 'ethers';
import { prisma } from '../services/prisma';
import { AppError, asyncHandler } from '../middleware/errors';
import { requireAuth, signSessionToken } from '../middleware/auth';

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
