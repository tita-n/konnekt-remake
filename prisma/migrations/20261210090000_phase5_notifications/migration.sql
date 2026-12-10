-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('REPLIES_MENTIONS', 'NEW_FOLLOWERS', 'MESSAGES', 'EVENT_REMINDERS', 'COMMUNITY', 'ANNOUNCEMENTS', 'MODERATION_ACCOUNT', 'AUDIENCE_POSTS');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('MENTION', 'REPLY', 'FOLLOW', 'MESSAGE', 'MESSAGE_REQUEST', 'EVENT_REMINDER_HOUR', 'EVENT_REMINDER_START', 'EVENT_UPDATE', 'EVENT_CANCELLED', 'EVENT_WAITLIST_PROMOTED', 'COMMUNITY_JOIN_APPROVED', 'COMMUNITY_JOIN_DECLINED', 'COMMUNITY_INVITE', 'COMMUNITY_ROLE', 'COMMUNITY_REMOVED', 'ANNOUNCEMENT', 'MODERATION_WARNING', 'MODERATION_CONTENT_REMOVED', 'MODERATION_SUSPENSION', 'MODERATION_REINSTATED', 'VERIFICATION_DECISION', 'AUDIENCE_POSTS');

-- CreateEnum
CREATE TYPE "NotificationScope" AS ENUM ('LEVEL', 'DEPARTMENT');

-- CreateEnum
CREATE TYPE "NotificationOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "PushDeliveryStatus" AS ENUM ('SENT', 'FAILED', 'PRUNED');

-- DropIndex

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "repliesMentions" BOOLEAN NOT NULL DEFAULT true,
    "newFollowers" BOOLEAN NOT NULL DEFAULT true,
    "messages" BOOLEAN NOT NULL DEFAULT true,
    "eventReminders" BOOLEAN NOT NULL DEFAULT true,
    "community" BOOLEAN NOT NULL DEFAULT true,
    "announcements" BOOLEAN NOT NULL DEFAULT true,
    "audiencePosts" BOOLEAN NOT NULL DEFAULT true,
    "pushLevel" BOOLEAN NOT NULL DEFAULT false,
    "pushDepartment" BOOLEAN NOT NULL DEFAULT false,
    "quietHoursEnabled" BOOLEAN NOT NULL DEFAULT false,
    "quietHoursStart" INTEGER NOT NULL DEFAULT 1320,
    "quietHoursEnd" INTEGER NOT NULL DEFAULT 420,
    "timeZone" TEXT NOT NULL DEFAULT 'Africa/Lagos',
    "showPreviews" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorId" TEXT,
    "kind" "NotificationKind" NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "collapseKey" TEXT,
    "readAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "pushedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationCursor" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationCursor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AudiencePostCounter" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "scope" "NotificationScope" NOT NULL,
    "departmentNodeId" TEXT,
    "level" INTEGER,
    "count" INTEGER NOT NULL DEFAULT 0,
    "lastPostAt" TIMESTAMP(3) NOT NULL,
    "lastPushedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudiencePostCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationOutbox" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "actorId" TEXT,
    "payload" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "endpointHash" TEXT NOT NULL,
    "keysEncrypted" TEXT NOT NULL,
    "deviceClass" TEXT NOT NULL DEFAULT 'unknown',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastSuccessAt" TIMESTAMP(3),
    "failureCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushBudget" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "lane" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushDelivery" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "status" "PushDeliveryStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_userId_key" ON "NotificationPreference"("userId");

-- CreateIndex
CREATE INDEX "NotificationPreference_universityId_idx" ON "NotificationPreference"("universityId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_universityId_userId_createdAt_idx" ON "Notification"("universityId", "userId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_universityId_userId_readAt_idx" ON "Notification"("universityId", "userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_universityId_dedupeKey_idx" ON "Notification"("universityId", "dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_expiresAt_idx" ON "Notification"("expiresAt");

-- CreateIndex
CREATE INDEX "NotificationCursor_universityId_userId_idx" ON "NotificationCursor"("universityId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_cursor_user_key" ON "NotificationCursor"("userId", "key");

-- CreateIndex
CREATE INDEX "AudiencePostCounter_universityId_scope_lastPostAt_idx" ON "AudiencePostCounter"("universityId", "scope", "lastPostAt");

-- CreateIndex
CREATE UNIQUE INDEX "audience_counter_scope" ON "AudiencePostCounter"("universityId", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationOutbox_dedupeKey_key" ON "NotificationOutbox"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationOutbox_status_scheduledFor_idx" ON "NotificationOutbox"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "NotificationOutbox_universityId_createdAt_idx" ON "NotificationOutbox"("universityId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpointHash_key" ON "PushSubscription"("endpointHash");

-- CreateIndex
CREATE INDEX "PushSubscription_universityId_userId_idx" ON "PushSubscription"("universityId", "userId");

-- CreateIndex
CREATE INDEX "PushBudget_universityId_day_idx" ON "PushBudget"("universityId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "push_budget_user_day_lane" ON "PushBudget"("userId", "day", "lane");

-- CreateIndex
CREATE INDEX "PushDelivery_universityId_createdAt_status_idx" ON "PushDelivery"("universityId", "createdAt", "status");

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationCursor" ADD CONSTRAINT "NotificationCursor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushBudget" ADD CONSTRAINT "PushBudget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex

-- RenameIndex

-- RenameIndex

-- RenameIndex

-- RenameIndex

-- RenameIndex

-- RenameIndex

-- RenameIndex

-- RenameIndex

