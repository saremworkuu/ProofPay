import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { ethers } from 'ethers';
import { prisma } from '../services/prisma';
import {
  assertEscrowTxSucceeded,
  compareAgreement,
  computeFeatureSpecHash,
  isChainEnabled,
  readChainFeature,
  readChainProject,
} from '../services/chain';
import { isValidRepoUrl } from '../services/github';
import { AppError, asyncHandler } from '../middleware/errors';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/roles';

export const projectsRouter = Router();

const DEFAULT_REVIEW_WINDOW_DAYS = 5;
const DEFAULT_GRACE_PERIOD_DAYS = 3;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

interface FeatureInput {
  title: string;
  description: string;
  price: Prisma.Decimal;
  deadline: Date;
  checks: Array<{ name: string; description: string; command: string }>;
}

function parsePositiveDecimal(raw: unknown, label: string): Prisma.Decimal {
  try {
    const dec = new Prisma.Decimal(String(raw ?? '').trim());
    if (!dec.isFinite() || dec.lte(0)) {
      throw new Error('non-positive');
    }
    return dec;
  } catch {
    throw new AppError(400, `${label} must be a positive number.`);
  }
}

function parseFeatureInputs(rawFeatures: unknown): FeatureInput[] {
  if (!Array.isArray(rawFeatures) || rawFeatures.length === 0) {
    throw new AppError(400, 'At least one feature is required.');
  }

  return rawFeatures.map((item, idx) => {
    const f = (item ?? {}) as Record<string, unknown>;
    const title = typeof f.title === 'string' ? f.title.trim() : '';
    const description = typeof f.description === 'string' ? f.description.trim() : '';
    const deadlineRaw = typeof f.deadline === 'string' ? f.deadline : '';
    const deadline = new Date(deadlineRaw);

    if (!title || !description) {
      throw new AppError(400, `Feature ${idx + 1} must include a title and description.`);
    }
    if (Number.isNaN(deadline.getTime())) {
      throw new AppError(400, `Feature ${idx + 1} must include a valid deadline.`);
    }

    const price = parsePositiveDecimal(f.price, `Feature ${idx + 1} price`);

    if (!Array.isArray(f.checks) || f.checks.length === 0) {
      throw new AppError(400, `Feature ${idx + 1} must include at least one automated check.`);
    }

    const checks = f.checks.map((c, cIdx) => {
      const check = (c ?? {}) as Record<string, unknown>;
      const name = typeof check.name === 'string' ? check.name.trim() : '';
      const checkDesc = typeof check.description === 'string' ? check.description.trim() : '';
      const command = typeof check.command === 'string' ? check.command.trim() : '';
      if (!name) {
        throw new AppError(400, `Feature ${idx + 1}, check ${cIdx + 1} requires a name.`);
      }
      return { name, description: checkDesc, command };
    });

    return { title, description, price, deadline, checks };
  });
}

function assertBudgetMatches(budget: Prisma.Decimal, features: FeatureInput[]): void {
  const total = features.reduce((sum, f) => sum.add(f.price), new Prisma.Decimal(0));
  if (!total.eq(budget)) {
    throw new AppError(
      400,
      `Feature prices (${total.toFixed(2)}) must add up exactly to the project budget (${budget.toFixed(2)}).`,
      'BUDGET_MISMATCH'
    );
  }
}

export function serializeProject(project: any) {
  return {
    ...project,
    budget: project.budget?.toString?.() ?? String(project.budget),
    lockedAmount: project.lockedAmount?.toString?.() ?? String(project.lockedAmount),
    features: Array.isArray(project.features)
      ? project.features.map((f: any) => ({
          ...f,
          price: f.price?.toString?.() ?? String(f.price),
          reports: Array.isArray(f.reports)
            ? f.reports.map((r: any) => ({
                ...r,
                nonce: r.nonce?.toString?.() ?? String(r.nonce),
                sigDeadline: r.sigDeadline?.toString?.() ?? String(r.sigDeadline),
              }))
            : undefined,
        }))
      : undefined,
  };
}

const projectInclude = {
  client: { select: { id: true, wallet: true, displayName: true, githubUrl: true } },
  developer: { select: { id: true, wallet: true, displayName: true, githubUrl: true } },
  reviewer: {
    select: { id: true, wallet: true, displayName: true, reviewerSpecialty: true },
  },
  features: {
    orderBy: { order: 'asc' as const },
    include: {
      checks: true,
      reports: { orderBy: { executedAt: 'desc' as const }, take: 5 },
      disputes: { orderBy: { createdAt: 'desc' as const } },
    },
  },
  changeRequests: {
    orderBy: { createdAt: 'desc' as const },
    include: {
      author: { select: { id: true, wallet: true, displayName: true, role: true } },
    },
  },
};

function canViewProject(
  project: { clientId: string; developerId: string; reviewerId: string },
  auth: { userId: string; role: string }
): boolean {
  if (auth.role === 'admin') return true;
  return (
    project.clientId === auth.userId ||
    project.developerId === auth.userId ||
    project.reviewerId === auth.userId
  );
}

projectsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const where =
      auth.role === 'admin'
        ? {}
        : auth.role === 'reviewer'
          ? { reviewerId: auth.userId }
          : {
              OR: [{ clientId: auth.userId }, { developerId: auth.userId }],
            };

    const projects = await prisma.project.findMany({
      where,
      include: projectInclude,
      orderBy: { createdAt: 'desc' },
    });

    res.json({ projects: projects.map(serializeProject) });
  })
);

projectsRouter.post(
  '/',
  requireAuth,
  requireRole('client'),
  asyncHandler(async (req, res) => {
    const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
    if (settings?.newProjectsPaused) {
      throw new AppError(
        503,
        settings.pauseReason
          ? `New projects are paused: ${settings.pauseReason}`
          : 'New project creation is temporarily paused by an administrator.',
        'PROJECTS_PAUSED'
      );
    }

    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const repoUrl = typeof body.repoUrl === 'string' ? body.repoUrl.trim() : '';
    const tokenSymbol =
      typeof body.tokenSymbol === 'string' && body.tokenSymbol.trim()
        ? body.tokenSymbol.trim().slice(0, 16)
        : 'tUSDC';
    const networkName =
      typeof body.networkName === 'string' && body.networkName.trim()
        ? body.networkName.trim().slice(0, 40)
        : 'Sepolia Testnet';
    const developerWallet =
      typeof body.developerWallet === 'string' ? body.developerWallet.trim() : '';
    const reviewerWallet =
      typeof body.reviewerWallet === 'string' ? body.reviewerWallet.trim() : '';
    const reviewWindowDays = Number.isInteger(body.reviewWindowDays)
      ? body.reviewWindowDays
      : DEFAULT_REVIEW_WINDOW_DAYS;
    const gracePeriodDays = Number.isInteger(body.gracePeriodDays)
      ? body.gracePeriodDays
      : DEFAULT_GRACE_PERIOD_DAYS;

    if (!title || !summary) {
      throw new AppError(400, 'Project title and summary are required.');
    }
    if (!isValidRepoUrl(repoUrl)) {
      throw new AppError(400, 'A valid repository URL is required.');
    }
    if (!ethers.isAddress(developerWallet) || !ethers.isAddress(reviewerWallet)) {
      throw new AppError(400, 'Valid developer and reviewer wallet addresses are required.');
    }
    if (reviewWindowDays < 1 || reviewWindowDays > 30) {
      throw new AppError(400, 'Review window must be between 1 and 30 days.');
    }
    if (gracePeriodDays < 1 || gracePeriodDays > 30) {
      throw new AppError(400, 'Grace period must be between 1 and 30 days.');
    }

    const devLower = developerWallet.toLowerCase();
    const revLower = reviewerWallet.toLowerCase();
    if (devLower === req.auth!.wallet) {
      throw new AppError(400, 'Client and developer must be different wallets.');
    }
    if (revLower === req.auth!.wallet || revLower === devLower) {
      throw new AppError(400, 'Reviewer must be independent from client and developer.');
    }

    const reviewer = await prisma.user.findUnique({ where: { wallet: revLower } });
    if (!reviewer || !reviewer.reviewerApproved) {
      throw new AppError(400, 'Selected reviewer must be an approved reviewer.');
    }

    const budget = parsePositiveDecimal(body.budget, 'Project budget');
    const features = parseFeatureInputs(body.features);
    assertBudgetMatches(budget, features);

    const devShort = `${ethers.getAddress(developerWallet).slice(0, 6)}...${ethers.getAddress(developerWallet).slice(-4)}`;
    const developer = await prisma.user.upsert({
      where: { wallet: devLower },
      update: {},
      create: {
        wallet: devLower,
        role: 'developer',
        displayName: devShort,
        onboarded: false,
      },
    });

    const contractAddress =
      process.env.ESCROW_CONTRACT_ADDRESS?.trim() ||
      '0x0000000000000000000000000000000000000000';

    const onChainProjectId =
      typeof body.onChainProjectId === 'string' && /^\d+$/.test(body.onChainProjectId.trim())
        ? body.onChainProjectId.trim()
        : null;

    const project = await prisma.project.create({
      data: {
        onChainProjectId,
        title,
        summary,
        repoUrl,
        tokenSymbol,
        networkName,
        contractAddress,
        state: 'Draft',
        budget,
        reviewWindowDays,
        gracePeriodDays,
        clientAccepted: true,
        developerAccepted: false,
        clientId: req.auth!.userId,
        developerId: developer.id,
        reviewerId: reviewer.id,
        features: {
          create: features.map((f, index) => ({
            order: index + 1,
            title: f.title,
            description: f.description,
            price: f.price,
            deadline: f.deadline,
            specHash: computeFeatureSpecHash({
              title: f.title,
              description: f.description,
              checks: f.checks,
            }),
            checks: {
              create: f.checks,
            },
          })),
        },
      },
      include: projectInclude,
    });

    res.status(201).json({ project: serializeProject(project) });
  })
);

projectsRouter.get(
  '/:projectId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
      include: projectInclude,
    });
    if (!project) {
      throw new AppError(404, 'Project not found.');
    }
    if (!canViewProject(project, req.auth!)) {
      throw new AppError(403, 'You do not have access to this project.');
    }
    res.json({ project: serializeProject(project) });
  })
);

projectsRouter.put(
  '/:projectId/features',
  requireAuth,
  requireRole('client'),
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
    });
    if (!project) {
      throw new AppError(404, 'Project not found.');
    }
    if (project.clientId !== req.auth!.userId) {
      throw new AppError(403, 'Only the project client can edit draft features.');
    }
    if (project.state !== 'Draft') {
      throw new AppError(
        409,
        'Agreement is locked once both sides accept and cannot be edited.',
        'AGREEMENT_LOCKED'
      );
    }

    const budget =
      req.body?.budget !== undefined
        ? parsePositiveDecimal(req.body.budget, 'Project budget')
        : project.budget;
    const features = parseFeatureInputs(req.body?.features);
    assertBudgetMatches(budget, features);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.feature.deleteMany({ where: { projectId: project.id } });
      return tx.project.update({
        where: { id: project.id },
        data: {
          budget,
          clientAccepted: true,
          developerAccepted: false,
          features: {
            create: features.map((f, index) => ({
              order: index + 1,
              title: f.title,
              description: f.description,
              price: f.price,
              deadline: f.deadline,
              specHash: computeFeatureSpecHash({
                title: f.title,
                description: f.description,
                checks: f.checks,
              }),
              checks: { create: f.checks },
            })),
          },
        },
        include: projectInclude,
      });
    });

    res.json({ project: serializeProject(updated) });
  })
);

projectsRouter.post(
  '/:projectId/accept',
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
    });
    if (!project) {
      throw new AppError(404, 'Project not found.');
    }
    if (project.state !== 'Draft') {
      throw new AppError(409, 'Only draft agreements can be accepted.');
    }

    const isClient = project.clientId === req.auth!.userId;
    const isDeveloper = project.developerId === req.auth!.userId;
    if (!isClient && !isDeveloper) {
      throw new AppError(403, 'Only the client or developer can accept this agreement.');
    }

    const nextClientAccepted = project.clientAccepted || isClient;
    const nextDeveloperAccepted = project.developerAccepted || isDeveloper;
    const nextState = nextClientAccepted && nextDeveloperAccepted ? 'Agreed' : 'Draft';

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: {
        clientAccepted: nextClientAccepted,
        developerAccepted: nextDeveloperAccepted,
        state: nextState,
      },
      include: projectInclude,
    });

    res.json({ project: serializeProject(updated) });
  })
);

projectsRouter.post(
  '/:projectId/request-changes',
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
    });
    if (!project) {
      throw new AppError(404, 'Project not found.');
    }
    if (project.state !== 'Draft') {
      throw new AppError(409, 'Changes can only be requested while in Draft state.');
    }

    const isClient = project.clientId === req.auth!.userId;
    const isDeveloper = project.developerId === req.auth!.userId;
    if (!isClient && !isDeveloper) {
      throw new AppError(403, 'Only project participants can request changes.');
    }

    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 5) {
      throw new AppError(400, 'Please describe the requested changes.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.changeRequest.create({
        data: {
          projectId: project.id,
          authorId: req.auth!.userId,
          message: message.slice(0, 1000),
        },
      });
      return tx.project.update({
        where: { id: project.id },
        data: isClient
          ? { developerAccepted: false }
          : { clientAccepted: false },
        include: projectInclude,
      });
    });

    res.json({ project: serializeProject(updated) });
  })
);

projectsRouter.post(
  '/:projectId/decline',
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
    });
    if (!project) {
      throw new AppError(404, 'Project not found.');
    }
    if (project.state !== 'Draft' && project.state !== 'Agreed') {
      throw new AppError(409, 'Funded or active projects cannot be declined.');
    }
    if (
      project.clientId !== req.auth!.userId &&
      project.developerId !== req.auth!.userId
    ) {
      throw new AppError(403, 'Only the client or developer can decline this agreement.');
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: { state: 'Cancelled' },
      include: projectInclude,
    });

    res.json({ project: serializeProject(updated) });
  })
);

/**
 * Client registered the locked agreement on-chain (createProject). Links the
 * on-chain id after checking the chain project is this exact agreement.
 * The developer then confirms with acceptProject, and the client funds.
 */
projectsRouter.post(
  '/:projectId/link-chain',
  requireAuth,
  requireRole('client'),
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
      include: {
        client: { select: { wallet: true } },
        developer: { select: { wallet: true } },
        reviewer: { select: { wallet: true } },
        features: { orderBy: { order: 'asc' }, select: { specHash: true } },
      },
    });
    if (!project) throw new AppError(404, 'Project not found.');
    if (project.clientId !== req.auth!.userId) {
      throw new AppError(403, 'Only the project client can register the agreement on-chain.');
    }
    if (project.state !== 'Agreed') {
      throw new AppError(409, 'Both sides must accept before the agreement goes on-chain.');
    }
    if (project.onChainProjectId) {
      throw new AppError(409, 'This agreement is already registered on-chain.', 'ALREADY_LINKED');
    }
    const onChainProjectId =
      typeof req.body?.onChainProjectId === 'string' && /^\d+$/.test(req.body.onChainProjectId.trim())
        ? req.body.onChainProjectId.trim()
        : '';
    const txHash = typeof req.body?.txHash === 'string' ? req.body.txHash.trim() : '';
    if (!onChainProjectId) throw new AppError(400, 'onChainProjectId is required.');
    if (!TX_HASH_RE.test(txHash)) throw new AppError(400, 'Provide the createProject transaction hash.');

    if (isChainEnabled()) {
      await assertEscrowTxSucceeded(txHash);
      const chainProject = await readChainProject(onChainProjectId);
      const chainSpecHashes = await Promise.all(
        project.features.map((_, i) => readChainFeature(onChainProjectId, i).then((f) => f.specHash))
      );
      const mismatch = compareAgreement(chainProject, chainSpecHashes, {
        clientWallet: project.client.wallet,
        developerWallet: project.developer.wallet,
        reviewerWallet: project.reviewer.wallet,
        featureSpecHashes: project.features.map((f) => f.specHash),
      });
      if (mismatch) throw new AppError(409, mismatch, 'AGREEMENT_MISMATCH');
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: { onChainProjectId },
      include: projectInclude,
    });
    res.json({ project: serializeProject(updated) });
  })
);

projectsRouter.post(
  '/:projectId/fund',
  requireAuth,
  requireRole('client'),
  asyncHandler(async (req, res) => {
    const project = await prisma.project.findUnique({
      where: { id: req.params.projectId },
    });
    if (!project) {
      throw new AppError(404, 'Project not found.');
    }
    if (project.clientId !== req.auth!.userId) {
      throw new AppError(403, 'Only the project client can fund the escrow.');
    }
    if (project.state !== 'Agreed') {
      throw new AppError(409, 'Both sides must accept before the project can be funded.');
    }

    const txHash =
      typeof req.body?.fundingTxHash === 'string' ? req.body.fundingTxHash.trim() : '';
    if (!TX_HASH_RE.test(txHash)) {
      throw new AppError(400, 'Provide a valid funding transaction hash.');
    }

    const lockedAmount =
      req.body?.lockedAmount !== undefined
        ? parsePositiveDecimal(req.body.lockedAmount, 'Locked amount')
        : project.budget;
    if (!lockedAmount.eq(project.budget)) {
      throw new AppError(400, 'Funded amount must match the agreed project budget.');
    }

    const onChainProjectId =
      typeof req.body?.onChainProjectId === 'string' &&
      /^\d+$/.test(req.body.onChainProjectId.trim())
        ? req.body.onChainProjectId.trim()
        : project.onChainProjectId;

    // FR-3.2: work starts only once the contract shows full funding, for the
    // same agreement (parties and per-feature spec hashes) that was locked here.
    if (isChainEnabled()) {
      if (!onChainProjectId) {
        throw new AppError(400, 'Provide the onChainProjectId returned by createProject.');
      }
      await assertEscrowTxSucceeded(txHash);
      const full = await prisma.project.findUniqueOrThrow({
        where: { id: project.id },
        include: {
          client: { select: { wallet: true } },
          developer: { select: { wallet: true } },
          reviewer: { select: { wallet: true } },
          features: { orderBy: { order: 'asc' }, select: { specHash: true } },
        },
      });
      const chainProject = await readChainProject(onChainProjectId);
      if (chainProject.state !== 'Funded' && chainProject.state !== 'Active') {
        throw new AppError(409, `On-chain project is ${chainProject.state}, not Funded.`, 'CHAIN_STATE_MISMATCH');
      }
      const chainSpecHashes = await Promise.all(
        full.features.map((_, i) => readChainFeature(onChainProjectId, i).then((f) => f.specHash))
      );
      const mismatch = compareAgreement(chainProject, chainSpecHashes, {
        clientWallet: full.client.wallet,
        developerWallet: full.developer.wallet,
        reviewerWallet: full.reviewer.wallet,
        featureSpecHashes: full.features.map((f) => f.specHash),
      });
      if (mismatch) throw new AppError(409, mismatch, 'AGREEMENT_MISMATCH');
    }

    const updated = await prisma.project.update({
      where: { id: project.id },
      data: {
        state: 'Funded',
        lockedAmount,
        fundingTxHash: txHash,
        fundedAt: new Date(),
        ...(onChainProjectId ? { onChainProjectId } : {}),
      },
      include: projectInclude,
    });

    res.json({ project: serializeProject(updated) });
  })
);
