-- Backfill resolved BIO mentions once. Idempotent: the deterministic primary
-- key is derived from the bio owner and the resolved user. Unresolved handles,
-- inactive accounts, self-mentions and blocked pairs are never inserted.
INSERT INTO "Mention" ("id", "universityId", "sourceType", "sourceId", "mentionedUserId", "createdAt")
SELECT
  'mbio' || md5(u."id" || ':' || target."id"),
  u."universityId",
  'BIO'::"MentionSourceType",
  u."id",
  target."id",
  CURRENT_TIMESTAMP
FROM "User" u
CROSS JOIN LATERAL regexp_matches(
  COALESCE(u."bio", ''),
  '(?:^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{3,30})',
  'g'
) AS m(handle)
JOIN "User" target
  ON target."universityId" = u."universityId"
 AND lower(target."username") = lower(m.handle[1])
 AND target."status" IN ('VERIFIED', 'ALUMNI')
 AND target."id" <> u."id"
WHERE u."bio" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Block" b
    WHERE (b."userId" = u."id" AND b."blockedUserId" = target."id")
       OR (b."userId" = target."id" AND b."blockedUserId" = u."id")
  )
ON CONFLICT ("id") DO NOTHING;
