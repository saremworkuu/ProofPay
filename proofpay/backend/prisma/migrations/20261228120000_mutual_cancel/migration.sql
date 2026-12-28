-- Mutual early cancel (SRS FR-6.3)
ALTER TYPE "FeatureState" ADD VALUE 'Cancelled';

ALTER TABLE "Project" ADD COLUMN "cancelProposedById" TEXT,
ADD COLUMN "cancelDeveloperAmount" DECIMAL(18,6),
ADD COLUMN "cancelLockedAmount" DECIMAL(18,6),
ADD COLUMN "cancelProposedAt" TIMESTAMP(3),
ADD COLUMN "cancelTxHash" TEXT,
ADD COLUMN "cancelledAt" TIMESTAMP(3);

-- An open dispute on a feature closed by a mutual cancel needs no reviewer decision.
ALTER TYPE "DisputeStatus" ADD VALUE 'ClosedByMutualCancel';
