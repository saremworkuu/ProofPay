import { Router } from 'express';
import { prisma } from '../services/prisma';
import { signTestResultAttestation } from '../services/attester';
import {
  dispatchTestRun,
  extractRunnerSecret,
  isValidCommitHash,
  isValidRepoUrl,
  verifyRunnerSecret,
} from '../services/github';
import { validateRunnerReport } from '../services/report-validation';
import {
  assertChainFeatureState,
  assertEscrowTxSucceeded,
  isChainEnabled,
  relayTestResult,
} from '../services/chain';
import { AppError, asyncHandler } from '../middleware/errors';
import { notifyEvents } from '../services/notifications';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/roles';

export const featuresRouter = Router();

const DAY_MS = 24 * 60 * 60 * 1000;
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

featuresRouter.post(
  '/:projectId/features/:featureId/submit',
  requireAuth,
  requireRole('developer'),
  asyncHandler(async (req, res) => {
    const { projectId, featureId } = req.params;
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new AppError(404, 'Project not found.');
    if (project.developerId !== req.auth!.userId) {
      throw new AppError(403, 'Only the assigned developer can submit work.');
    }
    if (project.state !== 'Funded' && project.state !== 'Active') {
      throw new AppError(409, 'Work can only be submitted on funded or active projects.');
    }

    const feature = await prisma.feature.findFirst({
      where: { id: featureId, projectId },
    });
    if (!feature) throw new AppError(404, 'Feature not found.');
    if (feature.state !== 'Pending' && feature.state !== 'SubmittedFailed') {
      throw new AppError(409, 'This feature cannot receive a new submission in its current state.');
    }

    const repoUrl = typeof req.body?.repoUrl === 'string' ? req.body.repoUrl.trim() : '';
    const commitHash =
      typeof req.body?.commitHash === 'string' ? req.body.commitHash.trim() : '';
    if (!isValidRepoUrl(repoUrl)) {
      throw new AppError(400, 'Please submit a valid repository URL.');
    }
    if (!isValidCommitHash(commitHash)) {
      throw new AppError(400, 'Please submit a valid 7 to 40 character hex commit hash.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (project.state === 'Funded') {
        await tx.project.update({
          where: { id: projectId },
          data: { state: 'Active' },
        });
      }
      return tx.feature.update({
        where: { id: featureId },
        data: {
          submittedRepoUrl: repoUrl,
          submittedCommit: commitHash,
          submittedAt: new Date(),
        },
        include: { checks: true },
      });
    });

    // Start the locked tests (FR-4.2). Submission is saved even if dispatch fails,
    // so the developer or an operator can retry the run.
    const testRun = await dispatchTestRun({
      projectId,
      featureId,
      repoUrl,
      commitHash,
    });
    await notifyEvents.submitted(projectId, featureId, feature.title);

    res.json({
      feature: {
        ...updated,
        price: updated.price.toString(),
      },
      testRun,
    });
  })
);

/**
 * Called strictly by the CI test runner (x-runner-secret) to fetch the locked
 * checks and their agreement fingerprint before running anything (FR-4.3).
 */
featuresRouter.get(
  '/:projectId/features/:featureId/spec',
  asyncHandler(async (req, res) => {
    if (!verifyRunnerSecret(extractRunnerSecret(req.headers))) {
      throw new AppError(401, 'Unauthorized test runner request.', 'INVALID_RUNNER_SECRET');
    }
    const { projectId, featureId } = req.params;
    const feature = await prisma.feature.findFirst({
      where: { id: featureId, projectId },
      include: {
        project: { select: { state: true, repoUrl: true } },
        // Creation order == agreement order; the spec hash depends on it.
        checks: { orderBy: { id: 'asc' } },
      },
    });
    if (!feature) throw new AppError(404, 'Feature not found.');
    if (feature.project.state !== 'Funded' && feature.project.state !== 'Active') {
      throw new AppError(409, 'Project is not accepting test runs.');
    }
    if (feature.state !== 'Pending' && feature.state !== 'SubmittedFailed') {
      throw new AppError(409, 'Feature is not waiting for a test run.');
    }
    if (!feature.submittedCommit) {
      throw new AppError(409, 'Feature has no submitted commit yet.', 'NO_SUBMISSION');
    }

    res.json({
      spec: {
        projectId,
        featureId,
        title: feature.title,
        description: feature.description,
        checks: feature.checks.map((c) => ({
          name: c.name,
          description: c.description,
          command: c.command,
        })),
        specHash: feature.specHash,
        repoUrl: feature.submittedRepoUrl ?? feature.project.repoUrl,
        commitHash: feature.submittedCommit,
      },
    });
  })
);

/**
 * Called strictly by the CI test runner authenticated with TEST_RUNNER_SECRET
 * (via x-runner-secret, x-dispatch-token, or Authorization: Bearer).
 * Signs an EIP-712 TestResult payload using ATTESTER_PRIVATE_KEY from process.env only.
 */
featuresRouter.post(
  '/:projectId/features/:featureId/report',
  asyncHandler(async (req, res) => {
    const providedSecret = extractRunnerSecret(req.headers);
    if (!verifyRunnerSecret(providedSecret)) {
      throw new AppError(401, 'Unauthorized test runner request.', 'INVALID_RUNNER_SECRET');
    }

    const { projectId, featureId } = req.params;
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new AppError(404, 'Project not found.');
    if (project.state !== 'Funded' && project.state !== 'Active') {
      throw new AppError(409, 'Project is not accepting test reports.');
    }

    const feature = await prisma.feature.findFirst({
      where: { id: featureId, projectId },
      include: { checks: { select: { name: true } } },
    });
    if (!feature) throw new AppError(404, 'Feature not found.');
    if (feature.state !== 'Pending' && feature.state !== 'SubmittedFailed') {
      throw new AppError(409, 'Feature is not in a state that accepts new test reports.');
    }

    const body = req.body ?? {};
    const validation = validateRunnerReport(feature, body);
    if (!validation.ok) {
      throw new AppError(422, validation.error, validation.code);
    }
    const repoUrl =
      typeof body.repoUrl === 'string' && body.repoUrl.trim()
        ? body.repoUrl.trim()
        : (feature.submittedRepoUrl ?? project.repoUrl);
    // validateRunnerReport guarantees this equals the submitted commit.
    const commitHash = feature.submittedCommit!.trim();
    const overallPassed = validation.overallPassed;
    const totalDurationMs =
      Number.isInteger(body.totalDurationMs) && body.totalDurationMs >= 0
        ? body.totalDurationMs
        : 0;
    const checksJson = {
      checks: validation.checks,
      reportHash: typeof body.reportHash === 'string' ? body.reportHash : null,
      resolvedCommit: typeof body.resolvedCommit === 'string' ? body.resolvedCommit : null,
      runner: body.runner && typeof body.runner === 'object' ? body.runner : null,
    };

    if (!isValidRepoUrl(repoUrl)) {
      throw new AppError(400, 'Valid repository URL is required.');
    }
    if (!isValidCommitHash(commitHash)) {
      throw new AppError(400, 'Valid commit hash is required.');
    }

    let nonce: bigint;
    try {
      nonce = BigInt(String(body.nonce ?? Date.now()));
      if (nonce < 0n) throw new Error('negative');
    } catch {
      throw new AppError(400, 'nonce must be a non-negative integer.');
    }

    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    let sigDeadline: bigint;
    try {
      sigDeadline =
        body.sigDeadline !== undefined
          ? BigInt(String(body.sigDeadline))
          : nowSec + 3600n;
    } catch {
      throw new AppError(400, 'sigDeadline must be a valid Unix timestamp.');
    }
    if (sigDeadline <= nowSec) {
      throw new AppError(400, 'Signature deadline must be in the future.');
    }

    if (!project.onChainProjectId || !/^\d+$/.test(project.onChainProjectId)) {
      throw new AppError(
        409,
        'Project must be linked to an onChainProjectId before signing attestations.',
        'MISSING_CHAIN_ID'
      );
    }

    const { signature, commitBytes32, signerAddress } = await signTestResultAttestation({
      onChainProjectId: BigInt(project.onChainProjectId),
      onChainFeatureIndex: BigInt(feature.order - 1),
      commitHash,
      passed: overallPassed,
      nonce,
      sigDeadline,
    });

    // Put the signed result on-chain before recording it, so the database never
    // shows Passed for a feature the contract still sees as Pending (FR-4.5).
    let relayTxHash: string | null = null;
    if (isChainEnabled()) {
      try {
        const relay = await relayTestResult({
          onChainProjectId: BigInt(project.onChainProjectId),
          featureIndex: BigInt(feature.order - 1),
          commitBytes32,
          passed: overallPassed,
          nonce,
          sigDeadline,
          signature,
        });
        relayTxHash = relay.txHash;
      } catch (err) {
        // 502 so the runner retries; same nonce, so a retry can never double-record.
        throw new AppError(
          502,
          `Could not record the result on-chain: ${err instanceof Error ? err.message : String(err)}`,
          'RELAY_FAILED'
        );
      }
    }

    const reviewWindowEndsAt = overallPassed
      ? new Date(Date.now() + project.reviewWindowDays * DAY_MS)
      : null;

    const { report, updatedFeature } = await prisma.$transaction(async (tx) => {
      const createdReport = await tx.testReport.create({
        data: {
          featureId: feature.id,
          commitHash,
          repoUrl,
          overallPassed,
          totalDurationMs,
          checksJson,
          nonce,
          sigDeadline,
          attesterSignature: signature,
          relayTxHash,
        },
      });

      const nextFeature = await tx.feature.update({
        where: { id: feature.id },
        data: {
          state: overallPassed ? 'Passed' : 'SubmittedFailed',
          submittedRepoUrl: repoUrl,
          submittedCommit: commitHash,
          submittedAt: feature.submittedAt ?? new Date(),
          reviewWindowEndsAt,
        },
      });

      if (project.state === 'Funded') {
        await tx.project.update({
          where: { id: project.id },
          data: { state: 'Active' },
        });
      }

      return { report: createdReport, updatedFeature: nextFeature };
    });
    await notifyEvents.testResult(project.id, feature.id, feature.title, overallPassed, reviewWindowEndsAt);

    res.status(201).json({
      feature: {
        ...updatedFeature,
        price: updatedFeature.price.toString(),
      },
      report: {
        ...report,
        nonce: report.nonce.toString(),
        sigDeadline: report.sigDeadline.toString(),
      },
      attestation: {
        commitBytes32,
        signerAddress,
        signature,
        nonce: nonce.toString(),
        sigDeadline: sigDeadline.toString(),
        relayTxHash,
      },
    });
  })
);

featuresRouter.post(
  '/:projectId/features/:featureId/release',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { projectId, featureId } = req.params;
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new AppError(404, 'Project not found.');

    const isClient = project.clientId === req.auth!.userId;
    const isDeveloper = project.developerId === req.auth!.userId;
    if (!isClient && !isDeveloper) {
      throw new AppError(403, 'Only the client or developer can release feature payment.');
    }

    const feature = await prisma.feature.findFirst({
      where: { id: featureId, projectId },
    });
    if (!feature) throw new AppError(404, 'Feature not found.');
    if (feature.state !== 'Passed') {
      throw new AppError(409, 'Only passed features can be released for payment.');
    }

    if (isDeveloper && !isClient) {
      if (!feature.reviewWindowEndsAt || Date.now() < feature.reviewWindowEndsAt.getTime()) {
        throw new AppError(
          403,
          'Developer can only release payment after the review window ends.',
          'REVIEW_WINDOW_ACTIVE'
        );
      }
    }

    const txHash =
      typeof req.body?.txHash === 'string' && req.body.txHash.trim()
        ? req.body.txHash.trim()
        : null;
    if (txHash && !TX_HASH_RE.test(txHash)) {
      throw new AppError(400, 'Invalid settlement transaction hash.');
    }
    if (isChainEnabled()) {
      if (!txHash) throw new AppError(400, 'Provide the release transaction hash.');
      await assertEscrowTxSucceeded(txHash);
      await assertChainFeatureState(project.onChainProjectId, feature.order - 1, ['Paid']);
    }

    const updated = await prisma.feature.update({
      where: { id: featureId },
      data: {
        state: 'Paid',
        settlementTxHash: txHash,
        settledAt: new Date(),
      },
    });

    await maybeCompleteProject(projectId);
    await notifyEvents.paid(projectId, featureId, feature.title, feature.price, req.auth!.userId);

    res.json({
      feature: {
        ...updated,
        price: updated.price.toString(),
      },
    });
  })
);

featuresRouter.post(
  '/:projectId/features/:featureId/reclaim',
  requireAuth,
  requireRole('client'),
  asyncHandler(async (req, res) => {
    const { projectId, featureId } = req.params;
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new AppError(404, 'Project not found.');
    if (project.clientId !== req.auth!.userId) {
      throw new AppError(403, 'Only the project client can reclaim an overdue feature.');
    }

    const feature = await prisma.feature.findFirst({
      where: { id: featureId, projectId },
    });
    if (!feature) throw new AppError(404, 'Feature not found.');
    if (feature.state !== 'Pending' && feature.state !== 'SubmittedFailed') {
      throw new AppError(409, 'Only pending or failed features can be reclaimed.');
    }

    const reclaimEligibleAt =
      feature.deadline.getTime() + project.gracePeriodDays * DAY_MS;
    if (Date.now() < reclaimEligibleAt) {
      throw new AppError(
        409,
        `Reclaim is only available after the deadline plus ${project.gracePeriodDays} grace days.`,
        'GRACE_PERIOD_ACTIVE'
      );
    }

    const txHash =
      typeof req.body?.txHash === 'string' && req.body.txHash.trim()
        ? req.body.txHash.trim()
        : null;
    if (txHash && !TX_HASH_RE.test(txHash)) {
      throw new AppError(400, 'Invalid reclaim transaction hash.');
    }
    if (isChainEnabled()) {
      if (!txHash) throw new AppError(400, 'Provide the reclaim transaction hash.');
      await assertEscrowTxSucceeded(txHash);
      await assertChainFeatureState(project.onChainProjectId, feature.order - 1, ['Reclaimed']);
    }

    const updated = await prisma.feature.update({
      where: { id: featureId },
      data: {
        state: 'Reclaimed',
        settlementTxHash: txHash,
        settledAt: new Date(),
      },
    });

    await maybeCompleteProject(projectId);
    await notifyEvents.reclaimed(projectId, featureId, feature.title, feature.price);

    res.json({
      feature: {
        ...updated,
        price: updated.price.toString(),
      },
    });
  })
);
