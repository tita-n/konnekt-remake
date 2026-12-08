import "server-only";
// Password reset tokens are not university-scoped; the purge path is one of the
// few privileged callers that may address them.
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";

type TenantClient = ReturnType<typeof tenantDb>;

export const ACCOUNT_PURGE_BATCH = 50;

/**
 * Erase the personal data of an account whose 30-day grace period has elapsed.
 *
 * The row itself is kept: posts, comments, reports and moderation history
 * reference it, several relations are `Restrict`, and hard deletion would either
 * fail or erase the moderation trail. What goes is everything that identifies
 * the person: email, username, password hash, name, photo, bio, matric number,
 * academic placement, interests, counters and discovery flags. Auth artefacts
 * and role grants are deleted. The status stays DELETED_PENDING, which every
 * guard already treats as "cannot use the app"; the tombstone can never be
 * reached by login because the email and password are gone.
 *
 * Idempotent: `purgeAfter` is cleared, so a second run finds nothing.
 */
export async function purgeAccount(db: TenantClient, userId: string): Promise<boolean> {
  const user = await db.user.findFirst({
    where: { id: userId, status: "DELETED_PENDING", purgeAfter: { lte: new Date() } },
    select: { id: true },
  });
  if (!user) return false;

  const tombstone = `deleted_${userId}`.slice(0, 32);
  await db.user.update({
    where: { id: userId },
    data: {
      email: `purged+${userId}@deleted.invalid`,
      username: tombstone,
      passwordHash: `purged-${userId}`,
      fullName: "Deleted account",
      photoUrl: null,
      bio: null,
      matricNumber: null,
      matricNormalized: null,
      departmentNodeId: null,
      level: null,
      isPostgraduate: false,
      interests: [],
      discoverable: false,
      activeStatus: false,
      readReceipts: false,
      showEventAttendance: false,
      emailVerified: false,
      verifiedAt: null,
      onboardingCompletedAt: null,
      lastActiveAt: null,
      deletedRequestedAt: null,
      purgeAfter: null,
      suspendedUntil: null,
      flaggedForReviewAt: null,
      followerCount: 0,
      followingCount: 0,
    },
  });

  await db.session.deleteMany({ where: { userId } });
  await db.emailCode.deleteMany({ where: { userId } });
  await platformDb.passwordResetToken.deleteMany({ where: { userId } });
  await db.roleAssignment.deleteMany({ where: { userId } });
  await db.draft.deleteMany({ where: { userId } });
  await db.verificationRequest.deleteMany({ where: { userId } });

  return true;
}

/** Purge every account whose `purgeAfter` has passed, oldest first. */
export async function purgeDueAccounts(
  db: TenantClient,
  options: { now?: Date; limit?: number } = {},
): Promise<{ purged: number }> {
  const now = options.now ?? new Date();
  const limit = Math.max(1, Math.min(options.limit ?? ACCOUNT_PURGE_BATCH, 500));
  const due = await db.user.findMany({
    where: { status: "DELETED_PENDING", purgeAfter: { lte: now } },
    select: { id: true },
    orderBy: { purgeAfter: "asc" },
    take: limit,
  });
  let purged = 0;
  for (const row of due) {
    if (await purgeAccount(db, row.id)) purged += 1;
  }
  return { purged };
}
