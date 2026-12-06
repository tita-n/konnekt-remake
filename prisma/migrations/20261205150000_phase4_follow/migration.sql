-- Phase 4: one-way follows, discovery dismissals and messaging preferences.
-- Expand-only: new enum, new tables and columns with defaults.

CREATE TYPE "WhoCanMessage" AS ENUM ('EVERYONE', 'FOLLOWING', 'NOBODY');

ALTER TABLE "User" ADD COLUMN "followerCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "followingCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "whoCanMessage" "WhoCanMessage" NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE "User" ADD COLUMN "discoverable" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN "readReceipts" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN "activeStatus" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "Follow" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "followerId" TEXT NOT NULL,
    "followedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Follow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FollowDismissal" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dismissedUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowDismissal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Follow_followerId_followedId_key" ON "Follow"("followerId", "followedId");
CREATE INDEX "Follow_universityId_followerId_createdAt_idx" ON "Follow"("universityId", "followerId", "createdAt");
CREATE INDEX "Follow_universityId_followedId_createdAt_idx" ON "Follow"("universityId", "followedId", "createdAt");

CREATE UNIQUE INDEX "FollowDismissal_userId_dismissedUserId_key" ON "FollowDismissal"("userId", "dismissedUserId");
CREATE INDEX "FollowDismissal_universityId_userId_createdAt_idx" ON "FollowDismissal"("universityId", "userId", "createdAt");

ALTER TABLE "Follow" ADD CONSTRAINT "Follow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Follow" ADD CONSTRAINT "Follow_followedId_fkey" FOREIGN KEY ("followedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowDismissal" ADD CONSTRAINT "FollowDismissal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowDismissal" ADD CONSTRAINT "FollowDismissal_dismissedUserId_fkey" FOREIGN KEY ("dismissedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
