import { prisma } from './prisma';
import { AppError } from '../middleware/errors';
import {
  assertChainFeatureState,
  assertEscrowTxSucceeded,
  isChainEnabled,
  readReviewerTimeoutStatus,
  relayReviewerTimeout,
} from './chain';
import { notifyEvents } from './notifications';

/** Must match ProofPayEscrow.REVIEWER_TIMEOUT. */
export const REVIEWER_TIMEOUT_MS = 7 * 86_400_000;

const TERMINAL_STATES = new Set(['Paid', 'Refunded', 'Reclaimed', 'Cancelled']);

export function reviewerDeadline(openedAt: Date): Date {
  return new Date(openedAt.getTime() + REVIEWER_TIMEOUT_MS);
}

/**
 * FR-7.7 fallback when the reviewer has not decided within 7 days. Same rule as
 * the contract: if the feature had passed all its checks the developer is paid;
 * if it was disputed after failing, it goes back to "tests failed".
 *
 * In chain mode the contract decides: the caller's transaction hash is checked,
 * or, without one, the backend relays applyReviewerTimeout itself.
 */
export async function applyDisputeTimeout(disputeId: string, txHash: string | null = null) {
  const dispute = await prisma.dispute.findUnique({
    where: { id: disputeId },
    include: { feature: true, project: { select: { id: true, onChainProjectId: true } } },
  });
  if (!dispute) throw new AppError(404, 'Dispute not found.');
  if (dispute.status !== 'Open') throw new AppError(409, 'This dispute is already closed.');
  const checksPassed = dispute.feature.reviewWindowEndsAt !== null;
  if (isChainEnabled()) {
    // The contract's clock decides when the 7 days are up.
    const onChainId = dispute.project.onChainProjectId;
    if (!onChainId) throw new AppError(409, 'Project is not linked on-chain.');
    const { availableAt, chainNow } = await readReviewerTimeoutStatus(onChainId, dispute.feature.order - 1);
    if (!txHash && chainNow < availableAt) {
      throw new AppError(409, `The reviewer has until ${new Date(availableAt * 1000).toISOString()} to decide.`, 'REVIEWER_TIME_LEFT');
    }
    if (txHash) {
      await assertEscrowTxSucceeded(txHash);
    } else {
      txHash = await relayReviewerTimeout(onChainId, dispute.feature.order - 1);
    }
    await assertChainFeatureState(onChainId, dispute.feature.order - 1, [checksPassed ? 'Paid' : 'SubmittedFailed']);
  } else {
    const deadline = reviewerDeadline(dispute.createdAt);
    if (Date.now() < deadline.getTime()) {
      throw new AppError(409, `The reviewer has until ${deadline.toISOString()} to decide.`, 'REVIEWER_TIME_LEFT');
    }
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const closed = await tx.dispute.update({
      where: { id: dispute.id },
      data: {
        status: checksPassed ? 'TimedOutPayDeveloper' : 'TimedOutNoDecision',
        resolvedAt: now,
        resolutionTxHash: txHash,
        resolutionNote: checksPassed
          ? 'No reviewer decision within 7 days. All checks had passed, so the developer was paid (fallback rule).'
          : 'No reviewer decision within 7 days. The checks had not passed, so the feature returned to "tests failed".',
      },
    });
    await tx.feature.update({
      where: { id: dispute.featureId },
      data: checksPassed
        ? { state: 'Paid', settlementTxHash: txHash, settledAt: now }
        : { state: 'SubmittedFailed' },
    });
    if (checksPassed) {
      const states = await tx.feature.findMany({ where: { projectId: dispute.projectId }, select: { state: true } });
      if (states.every((f) => TERMINAL_STATES.has(f.state))) {
        await tx.project.update({ where: { id: dispute.projectId }, data: { state: 'Completed' } });
      }
    }
    return closed;
  });

  await notifyEvents.disputeDecided(dispute.id);
  return updated;
}
