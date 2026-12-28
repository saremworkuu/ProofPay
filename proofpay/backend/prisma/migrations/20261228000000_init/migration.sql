-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('client', 'developer', 'reviewer', 'admin');

-- CreateEnum
CREATE TYPE "ProjectState" AS ENUM ('Draft', 'Agreed', 'Funded', 'Active', 'Completed', 'Cancelled');

-- CreateEnum
CREATE TYPE "FeatureState" AS ENUM ('Pending', 'SubmittedFailed', 'Passed', 'Disputed', 'Paid', 'Refunded', 'Reclaimed');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('Open', 'ResolvedPayDeveloper', 'ResolvedRefundClient');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'client',
    "displayName" TEXT NOT NULL,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bio" TEXT NOT NULL DEFAULT '',
    "githubUrl" TEXT NOT NULL DEFAULT '',
    "reviewerApproved" BOOLEAN NOT NULL DEFAULT false,
    "reviewerSpecialty" TEXT,
    "notifyEmail" TEXT,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "onSubmission" BOOLEAN NOT NULL DEFAULT true,
    "onTestResult" BOOLEAN NOT NULL DEFAULT true,
    "onReviewWindowEnding" BOOLEAN NOT NULL DEFAULT true,
    "onDisputeOpened" BOOLEAN NOT NULL DEFAULT true,
    "onPaymentReleased" BOOLEAN NOT NULL DEFAULT true,
    "onboarded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthNonce" (
    "id" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "onChainProjectId" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "repoUrl" TEXT NOT NULL,
    "tokenSymbol" TEXT NOT NULL DEFAULT 'tUSDC',
    "networkName" TEXT NOT NULL DEFAULT 'Sepolia Testnet',
    "contractAddress" TEXT NOT NULL,
    "state" "ProjectState" NOT NULL DEFAULT 'Draft',
    "budget" DECIMAL(18,6) NOT NULL,
    "lockedAmount" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "reviewWindowDays" INTEGER NOT NULL DEFAULT 5,
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 3,
    "clientAccepted" BOOLEAN NOT NULL DEFAULT true,
    "developerAccepted" BOOLEAN NOT NULL DEFAULT false,
    "fundingTxHash" TEXT,
    "fundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clientId" TEXT NOT NULL,
    "developerId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Feature" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "price" DECIMAL(18,6) NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "specHash" TEXT NOT NULL,
    "state" "FeatureState" NOT NULL DEFAULT 'Pending',
    "submittedRepoUrl" TEXT,
    "submittedCommit" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewWindowEndsAt" TIMESTAMP(3),
    "settlementTxHash" TEXT,
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Feature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestCheckSpec" (
    "id" TEXT NOT NULL,
    "featureId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "command" TEXT NOT NULL,

    CONSTRAINT "TestCheckSpec_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestReport" (
    "id" TEXT NOT NULL,
    "featureId" TEXT NOT NULL,
    "commitHash" TEXT NOT NULL,
    "repoUrl" TEXT NOT NULL,
    "overallPassed" BOOLEAN NOT NULL,
    "totalDurationMs" INTEGER NOT NULL,
    "checksJson" JSONB NOT NULL,
    "nonce" BIGINT NOT NULL,
    "sigDeadline" BIGINT NOT NULL,
    "attesterSignature" TEXT NOT NULL,
    "relayTxHash" TEXT,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRequest" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "featureId" TEXT NOT NULL,
    "checkName" TEXT NOT NULL,
    "checkIdHash" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidenceUrl" TEXT,
    "status" "DisputeStatus" NOT NULL DEFAULT 'Open',
    "resolutionNote" TEXT,
    "resolutionTxHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "openedById" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "newProjectsPaused" BOOLEAN NOT NULL DEFAULT false,
    "pauseReason" TEXT NOT NULL DEFAULT '',
    "updatedByWallet" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_wallet_key" ON "User"("wallet");

-- CreateIndex
CREATE UNIQUE INDEX "AuthNonce_nonce_key" ON "AuthNonce"("nonce");

-- CreateIndex
CREATE INDEX "AuthNonce_wallet_idx" ON "AuthNonce"("wallet");

-- CreateIndex
CREATE UNIQUE INDEX "Project_onChainProjectId_key" ON "Project"("onChainProjectId");

-- CreateIndex
CREATE INDEX "Project_clientId_idx" ON "Project"("clientId");

-- CreateIndex
CREATE INDEX "Project_developerId_idx" ON "Project"("developerId");

-- CreateIndex
CREATE INDEX "Project_reviewerId_idx" ON "Project"("reviewerId");

-- CreateIndex
CREATE INDEX "Project_state_idx" ON "Project"("state");

-- CreateIndex
CREATE INDEX "Feature_state_idx" ON "Feature"("state");

-- CreateIndex
CREATE UNIQUE INDEX "Feature_projectId_order_key" ON "Feature"("projectId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "TestReport_featureId_nonce_key" ON "TestReport"("featureId", "nonce");

-- CreateIndex
CREATE INDEX "Dispute_reviewerId_status_idx" ON "Dispute"("reviewerId", "status");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Feature" ADD CONSTRAINT "Feature_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestCheckSpec" ADD CONSTRAINT "TestCheckSpec_featureId_fkey" FOREIGN KEY ("featureId") REFERENCES "Feature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestReport" ADD CONSTRAINT "TestReport_featureId_fkey" FOREIGN KEY ("featureId") REFERENCES "Feature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRequest" ADD CONSTRAINT "ChangeRequest_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_featureId_fkey" FOREIGN KEY ("featureId") REFERENCES "Feature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

