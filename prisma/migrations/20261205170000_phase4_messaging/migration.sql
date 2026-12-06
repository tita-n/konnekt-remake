-- Phase 4: conversations, messages, requests, groups and message reports.
-- Expand-only. Every table is tenant-scoped by universityId.

ALTER TYPE "ModerationTargetType" ADD VALUE IF NOT EXISTS 'MESSAGE';

CREATE TYPE "ConversationType" AS ENUM ('DM', 'GROUP');
CREATE TYPE "ConversationMemberRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
CREATE TYPE "ConversationMemberState" AS ENUM ('ACTIVE', 'REQUESTED', 'INVITED', 'DECLINED', 'LEFT', 'REMOVED');
CREATE TYPE "MessageKind" AS ENUM ('TEXT', 'IMAGE', 'SYSTEM');

CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "type" "ConversationType" NOT NULL,
    "name" TEXT,
    "photoPublicId" TEXT,
    "createdById" TEXT NOT NULL,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" TIMESTAMP(3),
    "previewHidden" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "dmKey" TEXT,
    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConversationMember" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "ConversationMemberRole" NOT NULL DEFAULT 'MEMBER',
    "state" "ConversationMemberState" NOT NULL DEFAULT 'ACTIVE',
    "lastReadSeq" INTEGER NOT NULL DEFAULT 0,
    "mutedUntil" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "pinnedAt" TIMESTAMP(3),
    "invitedById" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConversationMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "senderId" TEXT NOT NULL,
    "kind" "MessageKind" NOT NULL DEFAULT 'TEXT',
    "body" TEXT,
    "mediaPublicId" TEXT,
    "replyToMessageId" TEXT,
    "clientMessageId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedForAll" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MessageHide" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageHide_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MessageReaction" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageReaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MessageReport" (
    "id" TEXT NOT NULL,
    "universityId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "messageIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reason" "ReportReason" NOT NULL,
    "details" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Conversation_universityId_dmKey_key" ON "Conversation"("universityId", "dmKey");
CREATE INDEX "Conversation_universityId_lastMessageAt_idx" ON "Conversation"("universityId", "lastMessageAt");

CREATE UNIQUE INDEX "ConversationMember_conversationId_userId_key" ON "ConversationMember"("conversationId", "userId");
CREATE INDEX "ConversationMember_universityId_userId_state_updatedAt_idx" ON "ConversationMember"("universityId", "userId", "state", "updatedAt");
CREATE INDEX "ConversationMember_universityId_conversationId_state_idx" ON "ConversationMember"("universityId", "conversationId", "state");

CREATE UNIQUE INDEX "Message_conversationId_seq_key" ON "Message"("conversationId", "seq");
CREATE UNIQUE INDEX "Message_conversationId_senderId_clientMessageId_key" ON "Message"("conversationId", "senderId", "clientMessageId");
CREATE INDEX "Message_universityId_conversationId_seq_idx" ON "Message"("universityId", "conversationId", "seq");
CREATE INDEX "Message_universityId_senderId_createdAt_idx" ON "Message"("universityId", "senderId", "createdAt");

CREATE UNIQUE INDEX "MessageHide_messageId_userId_key" ON "MessageHide"("messageId", "userId");
CREATE INDEX "MessageHide_universityId_userId_messageId_idx" ON "MessageHide"("universityId", "userId", "messageId");

CREATE UNIQUE INDEX "MessageReaction_messageId_userId_key" ON "MessageReaction"("messageId", "userId");
CREATE INDEX "MessageReaction_universityId_messageId_idx" ON "MessageReaction"("universityId", "messageId");

CREATE INDEX "MessageReport_universityId_status_createdAt_idx" ON "MessageReport"("universityId", "status", "createdAt");
CREATE INDEX "MessageReport_universityId_conversationId_status_idx" ON "MessageReport"("universityId", "conversationId", "status");

ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConversationMember" ADD CONSTRAINT "ConversationMember_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConversationMember" ADD CONSTRAINT "ConversationMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Message" ADD CONSTRAINT "Message_replyToMessageId_fkey" FOREIGN KEY ("replyToMessageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageReaction" ADD CONSTRAINT "MessageReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageReaction" ADD CONSTRAINT "MessageReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageReport" ADD CONSTRAINT "MessageReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MessageReport" ADD CONSTRAINT "MessageReport_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A group always keeps at least one ACTIVE owner, even outside the service.
CREATE OR REPLACE FUNCTION "conversation_keep_owner"() RETURNS trigger AS $$
DECLARE
  remaining integer;
  parent_exists boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.role <> 'OWNER' OR OLD.state <> 'ACTIVE' THEN
      RETURN OLD;
    END IF;
    SELECT EXISTS(SELECT 1 FROM "Conversation" WHERE id = OLD."conversationId") INTO parent_exists;
    IF NOT parent_exists THEN
      RETURN OLD;
    END IF;
    SELECT count(*) INTO remaining
    FROM "ConversationMember"
    WHERE "conversationId" = OLD."conversationId"
      AND id <> OLD.id
      AND role = 'OWNER'
      AND state = 'ACTIVE';
    IF remaining = 0 THEN
      RAISE EXCEPTION 'group must keep at least one owner';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.role <> 'OWNER' OR OLD.state <> 'ACTIVE' THEN
    RETURN NEW;
  END IF;
  IF NEW.role = 'OWNER' AND NEW.state = 'ACTIVE' THEN
    RETURN NEW;
  END IF;
  SELECT EXISTS(SELECT 1 FROM "Conversation" WHERE id = OLD."conversationId") INTO parent_exists;
  IF NOT parent_exists THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO remaining
  FROM "ConversationMember"
  WHERE "conversationId" = OLD."conversationId"
    AND id <> OLD.id
    AND role = 'OWNER'
    AND state = 'ACTIVE';
  IF remaining = 0 THEN
    RAISE EXCEPTION 'group must keep at least one owner';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "conversation_keep_owner_trigger"
BEFORE UPDATE OR DELETE ON "ConversationMember"
FOR EACH ROW EXECUTE FUNCTION "conversation_keep_owner"();
