-- Expand-only: a new support-case table. No existing table is changed.
CREATE TYPE "SupportCaseStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

CREATE TABLE "SupportCase" (
    "id" TEXT NOT NULL,
    "universityId" TEXT,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "screenshotRef" TEXT,
    "status" "SupportCaseStatus" NOT NULL DEFAULT 'OPEN',
    "internalNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportCase_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SupportCase_status_createdAt_idx" ON "SupportCase"("status", "createdAt");
CREATE INDEX "SupportCase_universityId_createdAt_idx" ON "SupportCase"("universityId", "createdAt");
CREATE INDEX "SupportCase_email_idx" ON "SupportCase"("email");
