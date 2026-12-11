-- Expand: record the policy decision or explicit acceptance that lets a direct
-- message membership be ACTIVE. Existing ACTIVE rows are backfilled once so the
-- guard can be installed without rewriting history.
ALTER TABLE "ConversationMember" ADD COLUMN "contactApprovedAt" TIMESTAMP(3);

UPDATE "ConversationMember"
SET "contactApprovedAt" = COALESCE("joinedAt", CURRENT_TIMESTAMP)
WHERE "state" = 'ACTIVE' AND "contactApprovedAt" IS NULL;

-- A DM recipient can only be ACTIVE when a policy decision or an explicit
-- acceptance recorded contactApprovedAt. The conversation creator's own row is
-- also required to carry it, so every active DM member has a recorded reason.
CREATE OR REPLACE FUNCTION konnekt_enforce_dm_approval() RETURNS trigger AS $$
DECLARE
  conversation_type "ConversationType";
BEGIN
  IF NEW."state" = 'ACTIVE' THEN
    SELECT "type" INTO conversation_type FROM "Conversation" WHERE "id" = NEW."conversationId";
    IF conversation_type = 'DM' AND NEW."contactApprovedAt" IS NULL THEN
      RAISE EXCEPTION 'An active direct-message member requires a recorded policy decision or acceptance';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER conversation_member_dm_approval
BEFORE INSERT OR UPDATE OF "state", "contactApprovedAt" ON "ConversationMember"
FOR EACH ROW EXECUTE FUNCTION konnekt_enforce_dm_approval();

-- A message can only be written by an ACTIVE member of that conversation, in
-- the same university, and never into a direct message the counterpart has
-- declined or left. This repeats the service rule at the database boundary.
CREATE OR REPLACE FUNCTION konnekt_enforce_message_sender() RETURNS trigger AS $$
DECLARE
  conversation_type "ConversationType";
  conversation_university TEXT;
BEGIN
  SELECT "type", "universityId" INTO conversation_type, conversation_university
  FROM "Conversation" WHERE "id" = NEW."conversationId";

  IF conversation_university IS NULL OR conversation_university <> NEW."universityId" THEN
    RAISE EXCEPTION 'Message conversation is missing or belongs to another university';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "ConversationMember"
    WHERE "conversationId" = NEW."conversationId"
      AND "userId" = NEW."senderId"
      AND "state" = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Only an active member may send a message';
  END IF;

  IF conversation_type = 'DM' AND EXISTS (
    SELECT 1 FROM "ConversationMember"
    WHERE "conversationId" = NEW."conversationId"
      AND "userId" <> NEW."senderId"
      AND "state" IN ('DECLINED', 'LEFT', 'REMOVED')
  ) THEN
    RAISE EXCEPTION 'The direct-message recipient is not available';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER message_sender_must_be_active
BEFORE INSERT ON "Message"
FOR EACH ROW EXECUTE FUNCTION konnekt_enforce_message_sender();
