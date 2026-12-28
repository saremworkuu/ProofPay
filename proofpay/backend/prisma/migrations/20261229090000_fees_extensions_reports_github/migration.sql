-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'Extension';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "githubId" TEXT,
ADD COLUMN     "githubLogin" TEXT,
ADD COLUMN     "githubVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "disputeFeeBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "platformFeeBps" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Feature" ADD COLUMN     "extensionReason" TEXT,
ADD COLUMN     "extensionRequestedAt" TIMESTAMP(3),
ADD COLUMN     "extensionRequestedDeadline" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TestReport" ADD COLUMN     "reportHash" TEXT,
ADD COLUMN     "reportUri" TEXT;

-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "feeAmount" DECIMAL(18,6) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "User_githubId_key" ON "User"("githubId");

