import { Router } from 'express';
import { ethers } from 'ethers';
import { prisma } from '../services/prisma';
import { AppError, asyncHandler } from '../middleware/errors';
import { isChainEnabled, readChainReputation, type ChainReputation } from '../services/chain';

export const recordsRouter = Router();

/**
 * Public verified track record endpoint.
 * Intentionally excludes ALL private project titles, feature titles, descriptions,
 * repository links, test logs, counterparty names, and email addresses.
 */
recordsRouter.get(
  '/:wallet',
  asyncHandler(async (req, res) => {
    const rawWallet = req.params.wallet?.trim() ?? '';
    if (!ethers.isAddress(rawWallet)) {
      throw new AppError(400, 'Please provide a valid wallet address.');
    }

    const checksummed = ethers.getAddress(rawWallet);
    const walletLower = checksummed.toLowerCase();

    // The contract's own counters are the portable record (FR-8.4): anyone can read
    // them from the chain without trusting this backend. Null in database-only mode
    // or if the RPC is unreachable (the page then falls back to the database view).
    let onChain: ChainReputation | null = null;
    if (isChainEnabled()) {
      try {
        onChain = await readChainReputation(checksummed);
      } catch (err) {
        console.warn('[records] could not read on-chain reputation:', (err as Error).message);
      }
    }

    const user = await prisma.user.findUnique({
      where: { wallet: walletLower },
      select: {
        id: true,
        wallet: true,
        displayName: true,
        role: true,
        skills: true,
        reviewerApproved: true,
        githubLogin: true,
        githubVerifiedAt: true,
        createdAt: true,
      },
    });

    if (!user) {
      res.json({
        wallet: checksummed,
        found: false,
        onChain,
        summary: {
          totalSettled: 0,
          paidCount: 0,
          refundedCount: 0,
          reclaimedCount: 0,
          onTimeRate: null,
        },
        history: [],
      });
      return;
    }

    const settledFeatures = await prisma.feature.findMany({
      where: {
        state: { in: ['Paid', 'Refunded', 'Reclaimed'] },
        project: {
          OR: [
            { clientId: user.id },
            { developerId: user.id },
            { reviewerId: user.id },
          ],
        },
      },
      select: {
        id: true,
        order: true,
        price: true,
        state: true,
        deadline: true,
        submittedAt: true,
        settledAt: true,
        settlementTxHash: true,
        project: {
          select: {
            id: true,
            tokenSymbol: true,
            clientId: true,
            developerId: true,
            reviewerId: true,
          },
        },
      },
      orderBy: { settledAt: 'desc' },
    });

    let paidCount = 0;
    let refundedCount = 0;
    let reclaimedCount = 0;
    let onTimeCount = 0;

    const history = settledFeatures.map((f) => {
      if (f.state === 'Paid') {
        paidCount += 1;
        if (f.submittedAt && f.submittedAt.getTime() <= f.deadline.getTime()) {
          onTimeCount += 1;
        }
      } else if (f.state === 'Refunded') {
        refundedCount += 1;
      } else if (f.state === 'Reclaimed') {
        reclaimedCount += 1;
      }

      const role =
        f.project.developerId === user.id
          ? 'developer'
          : f.project.clientId === user.id
            ? 'client'
            : 'reviewer';

      const escrowRef = f.project.id.slice(-6).toUpperCase();

      return {
        reference: `Escrow #${escrowRef} · Milestone #${f.order}`,
        role,
        status: f.state,
        amount: f.price.toString(),
        tokenSymbol: f.project.tokenSymbol,
        settledAt: f.settledAt,
        txHash: f.settlementTxHash,
      };
    });

    const totalSettled = history.length;

    // Reputation counters (FR-8.1, FR-8.2): project and dispute outcomes only, no private details.
    const involved = { OR: [{ clientId: user.id }, { developerId: user.id }, { reviewerId: user.id }] };
    const [projectsCompleted, projectsActive, resolvedDisputes] = await Promise.all([
      prisma.project.count({ where: { ...involved, state: 'Completed' } }),
      prisma.project.count({ where: { ...involved, state: { in: ['Funded', 'Active'] } } }),
      prisma.dispute.findMany({
        where: {
          status: { in: ['ResolvedPayDeveloper', 'ResolvedRefundClient', 'TimedOutPayDeveloper'] },
          project: { OR: [{ clientId: user.id }, { developerId: user.id }] },
        },
        select: { status: true, project: { select: { developerId: true } } },
      }),
    ]);
    let disputesWon = 0;
    let disputesLost = 0;
    for (const d of resolvedDisputes) {
      const isDeveloper = d.project.developerId === user.id;
      const developerWon = d.status === 'ResolvedPayDeveloper' || d.status === 'TimedOutPayDeveloper';
      if (isDeveloper === developerWon) disputesWon += 1;
      else disputesLost += 1;
    }
    const onTimeRate =
      paidCount > 0 ? Math.round((onTimeCount / paidCount) * 100) : null;

    // FR-6.3 / FR-8.3: projects both sides ended early, with the agreed split. Amounts only.
    const cancelled = await prisma.project.findMany({
      where: {
        state: 'Cancelled',
        cancelledAt: { not: null },
        cancelDeveloperAmount: { not: null },
        OR: [{ clientId: user.id }, { developerId: user.id }],
      },
      select: {
        id: true,
        tokenSymbol: true,
        clientId: true,
        cancelDeveloperAmount: true,
        cancelLockedAmount: true,
        cancelledAt: true,
        cancelTxHash: true,
      },
      orderBy: { cancelledAt: 'desc' },
    });
    const endedEarly = cancelled.map((p) => ({
      reference: `Escrow #${p.id.slice(-6).toUpperCase()}`,
      role: p.clientId === user.id ? 'client' : 'developer',
      developerAmount: p.cancelDeveloperAmount!.toString(),
      clientAmount: p.cancelLockedAmount ? p.cancelLockedAmount.sub(p.cancelDeveloperAmount!).toString() : null,
      tokenSymbol: p.tokenSymbol,
      endedAt: p.cancelledAt,
      txHash: p.cancelTxHash,
    }));

    // FR-7.8: a reviewer's public decision history. Outcomes and timing only:
    // no check names, reasons, notes or evidence (FR-8.3).
    const reviewed = await prisma.dispute.findMany({
      where: { reviewerId: user.id, status: { not: 'ClosedByMutualCancel' } },
      select: {
        status: true,
        createdAt: true,
        resolvedAt: true,
        resolutionTxHash: true,
        projectId: true,
        feature: { select: { order: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const OUTCOMES: Record<string, string> = {
      ResolvedPayDeveloper: 'paid_developer',
      ResolvedRefundClient: 'refunded_client',
      TimedOutPayDeveloper: 'no_decision_fallback',
      TimedOutNoDecision: 'no_decision_fallback',
    };
    const decisions = reviewed
      .filter((d) => d.status !== 'Open')
      .map((d) => ({
        reference: `Escrow #${d.projectId.slice(-6).toUpperCase()} · Milestone #${d.feature.order}`,
        outcome: OUTCOMES[d.status] ?? 'closed',
        openedAt: d.createdAt,
        decidedAt: d.resolvedAt,
        daysToDecide:
          d.resolvedAt && d.status.startsWith('Resolved')
            ? Math.round(((d.resolvedAt.getTime() - d.createdAt.getTime()) / 86_400_000) * 10) / 10
            : null,
        txHash: d.resolutionTxHash,
      }));
    const decided = decisions.filter((d) => d.daysToDecide !== null);
    const reviewer =
      reviewed.length > 0 || user.reviewerApproved
        ? {
            summary: {
              decided: decided.length,
              paidDeveloper: decisions.filter((d) => d.outcome === 'paid_developer').length,
              refundedClient: decisions.filter((d) => d.outcome === 'refunded_client').length,
              missedDeadline: decisions.filter((d) => d.outcome === 'no_decision_fallback').length,
              open: reviewed.filter((d) => d.status === 'Open').length,
              averageDaysToDecide:
                decided.length > 0
                  ? Math.round((decided.reduce((t, d) => t + d.daysToDecide!, 0) / decided.length) * 10) / 10
                  : null,
            },
            decisions,
          }
        : null;

    res.json({
      wallet: checksummed,
      found: true,
      onChain,
      profile: {
        displayName: user.displayName,
        role: user.role,
        skills: user.skills,
        reviewerApproved: user.reviewerApproved,
        // FR-1.5: only a GitHub account proven by signing in with GitHub is shown.
        githubLogin: user.githubVerifiedAt ? user.githubLogin : null,
        memberSince: user.createdAt,
      },
      summary: {
        totalSettled,
        paidCount,
        refundedCount,
        reclaimedCount,
        onTimeRate,
        projectsCompleted,
        projectsActive,
        disputesWon,
        disputesLost,
        endedEarlyCount: endedEarly.length,
      },
      history,
      endedEarly,
      reviewer,
    });
  })
);
