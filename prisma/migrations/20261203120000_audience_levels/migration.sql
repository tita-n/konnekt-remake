-- Expand phase: the audience becomes a scope node plus an optional level set.
-- audiencePath keeps its meaning (the scope prefix). audienceLevels is empty
-- for "all levels", so existing rows keep their visibility with no application
-- change. Legacy LEVEL rows move from the full path (which ended in the level)
-- to the department prefix plus a single-element level set.

ALTER TYPE "AudienceKind" ADD VALUE IF NOT EXISTS 'CUSTOM';
ALTER TYPE "EventAudienceKind" ADD VALUE IF NOT EXISTS 'CUSTOM';

ALTER TABLE "Post" ADD COLUMN "audienceLevels" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "Event" ADD COLUMN "audienceLevels" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "Announcement" ADD COLUMN "audienceLevels" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

-- Backfill is idempotent: only untouched LEVEL rows that still carry the level
-- as their final path segment are rewritten.
UPDATE "Post"
SET "audienceLevels" = ARRAY[("audiencePath"[array_length("audiencePath", 1)])::INTEGER],
    "audiencePath" = "audiencePath"[1:array_length("audiencePath", 1) - 1]
WHERE "audienceKind" = 'LEVEL'
  AND array_length("audiencePath", 1) >= 2
  AND cardinality("audienceLevels") = 0;

UPDATE "Event"
SET "audienceLevels" = ARRAY[("audiencePath"[array_length("audiencePath", 1)])::INTEGER],
    "audiencePath" = "audiencePath"[1:array_length("audiencePath", 1) - 1]
WHERE "audienceKind" = 'LEVEL'
  AND array_length("audiencePath", 1) >= 2
  AND cardinality("audienceLevels") = 0;

UPDATE "Announcement"
SET "audienceLevels" = ARRAY[("audiencePath"[array_length("audiencePath", 1)])::INTEGER],
    "audiencePath" = "audiencePath"[1:array_length("audiencePath", 1) - 1]
WHERE "audienceKind" = 'LEVEL'
  AND array_length("audiencePath", 1) >= 2
  AND cardinality("audienceLevels") = 0;

-- The level predicate lives in the same query as the path predicate; GIN makes
-- the membership test cheap when a hot scope has many level variants.
CREATE INDEX "Post_audienceLevels_idx" ON "Post" USING GIN ("audienceLevels");
CREATE INDEX "Event_audienceLevels_idx" ON "Event" USING GIN ("audienceLevels");
CREATE INDEX "Announcement_audienceLevels_idx" ON "Announcement" USING GIN ("audienceLevels");

-- Cheap indexed reach count for a scope node plus levels.
CREATE INDEX "User_universityId_status_departmentNodeId_level_idx"
  ON "User" ("universityId", "status", "departmentNodeId", "level");
