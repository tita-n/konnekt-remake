-- Event sharing to the feed. Additive only: a nullable link, its index, and a
-- partial unique index that enforces one share per user/event/audience kind
-- while ignoring deleted posts.
ALTER TABLE "Post" ADD COLUMN "sharedEventId" TEXT;

CREATE INDEX "Post_universityId_sharedEventId_idx" ON "Post"("universityId", "sharedEventId");

CREATE UNIQUE INDEX "Post_shared_event_author_audience_key"
  ON "Post"("universityId", "authorId", "sharedEventId", "audienceKind")
  WHERE "sharedEventId" IS NOT NULL AND "status" <> 'DELETED';

ALTER TABLE "Post" ADD CONSTRAINT "Post_sharedEventId_fkey"
  FOREIGN KEY ("sharedEventId") REFERENCES "Event"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
