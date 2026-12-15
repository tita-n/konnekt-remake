import type { PrismaClient } from "@prisma/client";
import type { PilotMetricRow } from "@/lib/domain/pilot-metrics";

/**
 * Reads one week of pilot counts per campus.
 *
 * This runs outside tenant scope on purpose: a platform admin sees every
 * campus, and the weekly job has no session. Every query still names the
 * university it counts, so no row can leak across campuses.
 */
export async function collectPilotMetrics(
  db: PrismaClient,
  options: { weeks?: number; now?: Date } = {},
): Promise<PilotMetricRow[]> {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - (options.weeks ?? 1) * 7 * 24 * 60 * 60 * 1000);

  const universities = await db.university.findMany({
    select: { id: true, name: true, shortName: true, signupCap: true, dailySignupCap: true },
    orderBy: { name: "asc" },
  });

  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);

  const rows: PilotMetricRow[] = [];
  for (const university of universities) {
    const universityId = university.id;
    const [signupsToday, verified, pending, newSignups, verifiedThisWeek, activeThisWeek, posts, comments, pendingReports] =
      await Promise.all([
        db.user.count({ where: { universityId, createdAt: { gte: startOfDay } } }),
        db.user.count({ where: { universityId, status: "VERIFIED" } }),
        db.user.count({ where: { universityId, status: "PENDING" } }),
        db.user.count({ where: { universityId, createdAt: { gte: since } } }),
        db.user.count({ where: { universityId, status: "VERIFIED", verifiedAt: { gte: since } } }),
        db.user.count({ where: { universityId, lastActiveAt: { gte: since } } }),
        db.post.count({ where: { universityId, createdAt: { gte: since }, removedAt: null } }),
        db.comment.count({ where: { universityId, createdAt: { gte: since }, status: { not: "REMOVED" } } }),
        db.report.count({ where: { universityId, status: "PENDING" } }),
      ]);
    rows.push({
      university: university.name,
      shortName: university.shortName,
      cap: university.signupCap,
      dailyCap: university.dailySignupCap,
      signupsToday,
      verified,
      pending,
      newSignups,
      verifiedThisWeek,
      activeThisWeek,
      posts,
      comments,
      pendingReports,
    });
  }
  return rows;
}
