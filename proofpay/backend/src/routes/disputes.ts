import { Router } from 'express';
import { ethers } from 'ethers';
import { prisma } from '../services/prisma';
import { isValidRepoUrl } from '../services/github';
import {
  assertChainFeatureState,
  assertEscrowTxSucceeded,
  isChainEnabled,
  readDisputeFeeHeld,
  toTokenUnits,
  ChainVerificationError,
} from '../services/chain';
import { feeOf } from '../services/fees';
import { AppError, asyncHandler } from '../middleware/errors';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/roles';
import { notifyEvents } from '../services/notifications';
import { applyDisputeTimeout, reviewerDeadline } from '../services/dispute-timeout';

export const disputesRouter = Router();

const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const TERMINAL_STATES = new Set(['Paid', 'Refunded', 'Reclaimed']);

async function maybeCompleteProject(projectId: string): Promise<void> {
  const features = await prisma.feature.findMany({
    where: { projectId },
    select: { state: true },
  });
  if (features.length > 0 && features.every((f) => TERMINAL_STATES.has(f.state))) {
    await prisma.project.update({
      where: { id: projectId },
      data: { state: 'Completed' },
    });
  }
}

disputesRouter.post(
  '/',
  requireAuth,
  requireRole('client', 'developer'),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const featureId = typeof body.featureId === 'string' ? body.featureId.trim() : '';
    const checkName = typeof body.checkName === 'string' ? body.checkName.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const evidenceUrl =
      typeof body.evidenceUrl === 'string' && body.evidenceUrl.trim()
        ? body.evidenceUrl.trim()
        : null;

    if (!projectId || !featureId) {
      throw new AppError(400, 'projectId and featureId are required.');
    }
    if (!checkName || Array.isArray(body.checkNames)) {
      throw new AppError(
        400,
        'A dispute must name exactly one automated check.',
        'SINGLE_CHECK_REQUIRED'
      );
    }
    if (reason.length < 10) {
      throw new AppError(400, 'Provide a clear dispute reason (at least 10 characters).');
    }
    if (evidenceUrl && !isValidRepoUrl(evidenceUrl)) {
      throw new AppError(400, 'Evidence URL must be a valid https:// URL.');
    }

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new AppError(404, 'Project not found.');
    if (
      project.clientId !== req.auth!.userId &&
      project.developerId !== req.auth!.userId
    ) {
      throw new AppError(403, 'Only the client or developer can open a dispute.');
    }

    const feature = await prisma.feature.findFirst({
      where: { id: featureId, projectId },
      include: { checks: true },
    });
    if (!feature) throw new AppError(404, 'Feature not found.');
    if (feature.state !== 'Passed' && feature.state !== 'SubmittedFailed') {
      throw new AppError(409, 'Disputes can only be opened on submitted or passed features.');
    }

    const matchedCheck = feature.checks.find(
      (c) => c.name.toLowerCase() === checkName.toLowerCase()
    );
    if (!matchedCheck) {
      throw new AppError(
        400,
        'Named check must match one of the checks defined on this feature.'
      );
    }

    // Mirrors the contract: a passed feature is only disputable inside its review window (FR-5.4).
    if (
      feature.state === 'Passed' &&
      feature.reviewWindowEndsAt &&
      Date.now() >= feature.reviewWindowEndsAt.getTime()
    ) {
      throw new AppError(409, 'The review window has ended; this feature can no longer be disputed.', 'REVIEW_WINDOW_CLOSED');
    }

    // Mirrors the contract: after one unanswered dispute on failed checks, another
    // would only delay the client's reclaim (FR-7.7).
    if (feature.state === 'SubmittedFailed') {
      const timedOut = await prisma.dispute.count({ where: { featureId: feature.id, status: 'TimedOutNoDecision' } });
      if (timedOut > 0) {
        throw new AppError(409, 'A dispute on these failed checks already went unanswered; fix and resubmit instead.', 'DISPUTE_ALREADY_TIMED_OUT');
      }
    }

    const checkIdHash = ethers.id(matchedCheck.name);
    // FR-7.9: a client stakes the dispute fee fixed in the agreement.
    const openedByClient = project.clientId === req.auth!.userId;
    const feeAmount = openedByClient ? feeOf(feature.price, project.disputeFeeBps) : feeOf(feature.price, 0);

    const openTxHash =
      typeof body.txHash === 'string' && body.txHash.trim() ? body.txHash.trim() : null;
    if (openTxHash && !TX_HASH_RE.test(openTxHash)) {
      throw new AppError(400, 'Invalid dispute transaction hash.');
    }
    if (isChainEnabled()) {
      if (!openTxHash) throw new AppError(400, 'Provide the openDispute transaction hash.');
      await assertEscrowTxSucceeded(openTxHash);
      await assertChainFeatureState(project.onChainProjectId, feature.order - 1, ['Disputed']);
      const held = await readDisputeFeeHeld(project.onChainProjectId!, feature.order - 1);
      if (held !== toTokenUnits(feeAmount)) {
        throw new ChainVerificationError('The dispute fee held on-chain does not match the agreed fee.');
      }
    }

    const dispute = await prisma.$transaction(async (tx) => {
      await tx.feature.update({
        where: { id: feature.id },
        data: { state: 'Disputed' },
      });
      return tx.dispute.create({
        data: {
          projectId: project.id,
          featureId: feature.id,
          checkName: matchedCheck.name,
          checkIdHash,
          reason: reason.slice(0, 1500),
          evidenceUrl,
          status: 'Open',
          openedById: req.auth!.userId,
          reviewerId: project.reviewerId,
          feeAmount,
        },
      });
    });

    await notifyEvents.disputeOpened(dispute.id);
    res.status(201).json({ dispute: { ...dispute, reviewerDeadline: reviewerDeadline(dispute.createdAt) } });
  })
);

disputesRouter.get(
  '/',
  requireAuth,
  requireRole('reviewer', 'admin'),
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const where = auth.role === 'reviewer' ? { reviewerId: auth.userId } : {};

    const disputes = await prisma.dispute.findMany({
      where,
      include: {
        project: { select: { id: true, title: true, tokenSymbol: true, networkName: true } },
        feature: {
          select: {
            id: true,
            order: true,
            title: true,
            price: true,
            state: true,
          },
        },
        openedBy: { select: { id: true, wallet: true, displayName: true, role: true } },
        reviewer: { select: { id: true, wallet: true, displayName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      disputes: disputes.map((d) => ({
        ...d,
        reviewerDeadline: reviewerDeadline(d.createdAt),
        feature: { ...d.feature, price: d.feature.price.toString() },
      })),
    });
  })
);

disputesRouter.get(
  '/:disputeId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const dispute = await prisma.dispute.findUnique({
      where: { id: req.params.disputeId },
      include: {
        project: {
          select: {
            id: true,
            title: true,
            tokenSymbol: true,
            networkName: true,
            clientId: true,
            developerId: true,
            reviewerId: true,
          },
        },
        feature: {
          include: {
            checks: true,
            reports: { orderBy: { executedAt: 'desc' }, take: 3 },
          },
        },
        openedBy: { select: { id: true, wallet: true, displayName: true, role: true } },
        reviewer: { select: { id: true, wallet: true, displayName: true } },
      },
    });
    if (!dispute) throw new AppError(404, 'Dispute not found.');

    const auth = req.auth!;
    const isAllowed =
      auth.role === 'admin' ||
      dispute.reviewerId === auth.userId ||
      dispute.project.clientId === auth.userId ||
      dispute.project.developerId === auth.userId;
    if (!isAllowed) {
      throw new AppError(403, 'You do not have access to this dispute.');
    }

    res.json({
      dispute: {
        ...dispute,
        reviewerDeadline: reviewerDeadline(dispute.createdAt),
        feature: {
          ...dispute.feature,
          price: dispute.feature.price.toString(),
          reports: dispute.feature.reports.map((r) => ({
            ...r,
            nonce: r.nonce.toString(),
            sigDeadline: r.sigDeadline.toString(),
          })),
        },
      },
    });
  })
);

disputesRouter.post(
  '/:disputeId/resolve',
  requireAuth,
  requireRole('reviewer'),
  asyncHandler(async (req, res) => {
    const dispute = await prisma.dispute.findUnique({
      where: { id: req.params.disputeId },
    });
    if (!dispute) throw new AppError(404, 'Dispute not found.');
    if (dispute.reviewerId !== req.auth!.userId) {
      throw new AppError(403, 'Only the assigned reviewer can resolve this dispute.');
    }
    if (dispute.status !== 'Open') {
      throw new AppError(409, 'This dispute has already been resolved.');
    }

    const decision = req.body?.decision;
    if (decision !== 'pay_developer' && decision !== 'refund_client') {
      throw new AppError(
        400,
        'Decision must be either pay_developer or refund_client.',
        'INVALID_DECISION'
      );
    }

    const resolutionNote =
      typeof req.body?.resolutionNote === 'string'
        ? req.body.resolutionNote.trim().slice(0, 1500)
        : '';
    if (resolutionNote.length < 5) {
      throw new AppError(400, 'Provide a short resolution note explaining the decision.');
    }

    const txHash =
      typeof req.body?.txHash === 'string' && req.body.txHash.trim()
        ? req.body.txHash.trim()
        : null;
    if (txHash && !TX_HASH_RE.test(txHash)) {
      throw new AppError(400, 'Invalid resolution transaction hash.');
    }

    const payDev = decision === 'pay_developer';
    if (isChainEnabled()) {
      if (!txHash) throw new AppError(400, 'Provide the resolveDispute transaction hash.');
      const disputedFeature = await prisma.feature.findUnique({
        where: { id: dispute.featureId },
        include: { project: { select: { onChainProjectId: true } } },
      });
      if (!disputedFeature) throw new AppError(404, 'Feature not found.');
      await assertEscrowTxSucceeded(txHash);
      // The on-chain outcome must be the decision being recorded.
      await assertChainFeatureState(
        disputedFeature.project.onChainProjectId,
        disputedFeature.order - 1,
        [payDev ? 'Paid' : 'Refunded']
      );
    }
    const nextStatus = payDev ? 'ResolvedPayDeveloper' : 'ResolvedRefundClient';
    const nextFeatureState = payDev ? 'Paid' : 'Refunded';

    const updated = await prisma.$transaction(async (tx) => {
      const resolved = await tx.dispute.update({
        where: { id: dispute.id },
        data: {
          status: nextStatus,
          resolutionNote,
          resolutionTxHash: txHash,
          resolvedAt: new Date(),
        },
      });
      await tx.feature.update({
        where: { id: dispute.featureId },
        data: {
          state: nextFeatureState,
          settlementTxHash: txHash,
          settledAt: new Date(),
        },
      });
      return resolved;
    });

    await maybeCompleteProject(dispute.projectId);
    await notifyEvents.disputeDecided(dispute.id);

    res.json({ dispute: updated });
  })
);

/**
 * FR-7.7: once the reviewer's 7 days are up, the client or developer can apply
 * the fallback rule now instead of waiting for the backend's periodic sweep.
 * In chain mode the backend relays applyReviewerTimeout (anyone may call it),
 * or checks the caller's own transaction when txHash is sent.
 */
disputesRouter.post(
  '/:disputeId/timeout',
  requireAuth,
  asyncHandler(async (req, res) => {
    const dispute = await prisma.dispute.findUnique({
      where: { id: req.params.disputeId },
      include: { project: { select: { clientId: true, developerId: true } } },
    });
    if (!dispute) throw new AppError(404, 'Dispute not found.');
    const auth = req.auth!;
    if (
      auth.role !== 'admin' &&
      dispute.project.clientId !== auth.userId &&
      dispute.project.developerId !== auth.userId
    ) {
      throw new AppError(403, 'Only the client, developer or an admin can apply the fallback.');
    }
    const txHash = typeof req.body?.txHash === 'string' && req.body.txHash.trim() ? req.body.txHash.trim() : null;
    if (txHash && !TX_HASH_RE.test(txHash)) throw new AppError(400, 'Invalid transaction hash.');
    const updated = await applyDisputeTimeout(dispute.id, txHash);
    res.json({ dispute: updated });
  })
);
