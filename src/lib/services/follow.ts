import "server-only";
import type { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { tenantDb, withTenantTransaction, type TenantClient } from "@/lib/db/tenant";
import {
  canFollow,
  discoveryReasonLabel,
  FOLLOW_LIMITS,
  isDiscoverable,
  type DiscoveryChip,
  type DiscoveryReason,
} from "@/lib/domain/follow";
import { SocialError } from "@/lib/posts/errors";
import { rateLimit } from "@/lib/security/rate-limit";
import { enqueueNotification } from "@/lib/notifications/producers";
import { isHiddenAuthor, loadRelationships, type SocialViewer } from "./social";

export interface PeopleCard {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  level: number | null;
  departmentName: string | null;
  followerCount: number;
  isFollowing: boolean;
  reason: string;
}

export interface FollowCounts {
  followers: number;
  following: number;
}

/**
 * A burst of concurrent follow toggles each opens one short transaction. The
 * default 2s wait is too tight for a cold CI Postgres, so give queueing room
 * without changing what the transaction does.
 */
const ATOMIC_WRITE_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

const peopleSelect = {
  id: true,
  username: true,
  fullName: true,
  photoUrl: true,
  level: true,
  status: true,
  discoverable: true,
  departmentNodeId: true,
  interests: true,
  followerCount: true,
  department: { select: { name: true } },
} satisfies Prisma.UserSelect;

type PeopleRow = Prisma.UserGetPayload<{ select: typeof peopleSelect }>;

function toCard(
  row: PeopleRow,
  following: Set<string>,
  reason: DiscoveryReason,
): PeopleCard {
  return {
    id: row.id,
    username: row.username,
    fullName: row.fullName,
    photoUrl: row.photoUrl,
    level: row.level,
    departmentName: row.department?.name ?? null,
    followerCount: row.followerCount,
    isFollowing: following.has(row.id),
    reason: discoveryReasonLabel(reason),
  };
}

/** Ids that must never appear in this viewer's discovery surfaces. */
async function exclusions(db: TenantClient, viewer: SocialViewer): Promise<string[]> {
  const [relationships, dismissals] = await Promise.all([
    loadRelationships(db, viewer.userId),
    db.followDismissal.findMany({
      where: { userId: viewer.userId },
      select: { dismissedUserId: true },
    }),
  ]);
  return [
    ...new Set([
      viewer.userId,
      ...relationships.blocked,
      ...relationships.blockedBy,
      ...dismissals.map((row) => row.dismissedUserId),
    ]),
  ];
}

function baseWhere(excluded: string[]): Prisma.UserWhereInput {
  return {
    id: { notIn: excluded },
    status: { in: ["VERIFIED", "ALUMNI"] },
    discoverable: true,
  };
}

/** Counters are read from the denormalized columns, never computed per viewer. */
export async function getFollowCounts(userId: string, universityId: string): Promise<FollowCounts> {
  const row = await tenantDb(universityId).user.findFirst({
    where: { id: userId },
    select: { followerCount: true, followingCount: true },
  });
  if (!row) return { followers: 0, following: 0 };
  return { followers: row.followerCount, following: row.followingCount };
}

export interface FollowState extends FollowCounts {
  isFollowing: boolean;
  followsYou: boolean;
  canFollow: boolean;
}

export async function getFollowState(viewer: SocialViewer, targetId: string): Promise<FollowState> {
  const db = tenantDb(viewer.universityId);
  const target = await db.user.findFirst({
    where: { id: targetId },
    select: { id: true, followerCount: true, followingCount: true, status: true, universityId: true },
  });
  if (!target) return { followers: 0, following: 0, isFollowing: false, followsYou: false, canFollow: false };
  const [following, followsYou, block] = await Promise.all([
    db.follow.findFirst({ where: { followerId: viewer.userId, followedId: targetId }, select: { id: true } }),
    db.follow.findFirst({ where: { followerId: targetId, followedId: viewer.userId }, select: { id: true } }),
    db.block.findFirst({
      where: {
        OR: [
          { userId: viewer.userId, blockedUserId: targetId },
          { userId: targetId, blockedUserId: viewer.userId },
        ],
      },
      select: { id: true },
    }),
  ]);
  const allowed = canFollow({
    actorId: viewer.userId,
    targetId,
    actorUniversityId: viewer.universityId,
    targetUniversityId: target.universityId,
    actorStatus: "VERIFIED",
    targetStatus: target.status,
    blockedEitherWay: Boolean(block),
  });
  return {
    followers: target.followerCount,
    following: target.followingCount,
    isFollowing: Boolean(following),
    followsYou: Boolean(followsYou),
    canFollow: allowed.allowed,
  };
}

/**
 * Follow or unfollow. Idempotent from the caller's perspective: asking for the
 * state you already have is successful and changes nothing. Counters are
 * updated in the same transaction as the row and clamped at zero by the
 * conditional update so a retry can never double-count.
 */
export async function setFollow(
  viewer: SocialViewer,
  input: { username: string; follow: boolean },
): Promise<{ following: boolean; followers: number }> {
  const db = tenantDb(viewer.universityId);
  const target = await db.user.findFirst({
    where: { username: input.username.toLowerCase() },
    select: { id: true, status: true, universityId: true },
  });
  if (!target) throw new SocialError("That student isn't available.", 404);

  const block = await db.block.findFirst({
    where: {
      OR: [
        { userId: viewer.userId, blockedUserId: target.id },
        { userId: target.id, blockedUserId: viewer.userId },
      ],
    },
    select: { id: true },
  });
  const decision = canFollow({
    actorId: viewer.userId,
    targetId: target.id,
    actorUniversityId: viewer.universityId,
    targetUniversityId: target.universityId,
    actorStatus: "VERIFIED",
    targetStatus: target.status,
    blockedEitherWay: Boolean(block),
  });
  if (!decision.allowed) {
    if (decision.reason === "blocked") throw new SocialError("That student isn't available.", 404);
    if (decision.reason === "self") throw new SocialError("You can't follow yourself.");
    throw new SocialError("That student isn't available.", 404);
  }

  const limit = await rateLimit(viewer.accountAgeHours < 24 ? "followYoung" : "follow", viewer.userId);
  if (!limit.success) {
    throw new SocialError("You've followed a lot of people today. Try again tomorrow.", 429, "rate_limited", limit.resetSeconds);
  }

  if (!input.follow) {
    const removed = await withTenantTransaction(viewer.universityId, async (tx) => {
      // deleteMany is the arbiter: concurrent unfollows race safely and only
      // the request that actually removed the row adjusts the counters.
      const result = await tx.follow.deleteMany({
        where: { followerId: viewer.userId, followedId: target.id },
      });
      if (result.count === 0) return 0;
      await tx.user.update({
        where: { id: target.id },
        data: { followerCount: { decrement: result.count } },
      });
      await tx.user.update({
        where: { id: viewer.userId },
        data: { followingCount: { decrement: result.count } },
      });
      return result.count;
    }, ATOMIC_WRITE_OPTIONS);
    if (removed > 0) {
      await writeAudit({
        actorId: viewer.userId,
        universityId: viewer.universityId,
        action: "follow.removed",
        targetType: "User",
        targetId: target.id,
        metadata: { following: false },
      }).catch(() => undefined);
    }
  } else {
    const created = await withTenantTransaction(viewer.universityId, async (tx) => {
      // createMany with skipDuplicates is one statement. A concurrent duplicate
      // is ignored by the database instead of aborting the transaction, so the
      // counters move exactly once for the pair that actually inserted.
      const result = await tx.follow.createMany({
        data: [
          {
            universityId: viewer.universityId,
            followerId: viewer.userId,
            followedId: target.id,
          },
        ],
        skipDuplicates: true,
      });
      if (result.count === 0) return 0;
      await tx.user.update({ where: { id: target.id }, data: { followerCount: { increment: result.count } } });
      await tx.user.update({ where: { id: viewer.userId }, data: { followingCount: { increment: result.count } } });
      // Same transaction as the follow: either both exist or neither does.
      const followRow = await tx.follow.findFirst({
        where: { followerId: viewer.userId, followedId: target.id },
        select: { id: true },
      });
      if (followRow) {
        await enqueueNotification(tx, {
          universityId: viewer.universityId,
          kind: "FOLLOW",
          category: "NEW_FOLLOWERS",
          actorId: viewer.userId,
          actorName: viewer.fullName,
          dedupeKey: `follow:${followRow.id}`,
          payload: {
            recipients: [target.id],
            title: "started following you",
            targetType: "Profile",
            targetId: viewer.username,
          },
        });
      }
      return result.count;
    }, ATOMIC_WRITE_OPTIONS);
    if (created > 0) {
      await writeAudit({
        actorId: viewer.userId,
        universityId: viewer.universityId,
        action: "follow.created",
        targetType: "User",
        targetId: target.id,
        metadata: { following: true },
      }).catch(() => undefined);
    }
  }

  const counts = await getFollowCounts(target.id, viewer.universityId);
  return { following: input.follow, followers: counts.followers };
}

/** Remembered "Not interested": the person never returns to discovery. */
export async function dismissPerson(viewer: SocialViewer, username: string): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const target = await db.user.findFirst({
    where: { username: username.toLowerCase(), status: { in: ["VERIFIED", "ALUMNI"] } },
    select: { id: true },
  });
  if (!target || target.id === viewer.userId) throw new SocialError("That student isn't available.", 404);
  await db.followDismissal.upsert({
    where: { userId_dismissedUserId: { userId: viewer.userId, dismissedUserId: target.id } },
    create: {
      universityId: viewer.universityId,
      userId: viewer.userId,
      dismissedUserId: target.id,
    },
    update: {},
  });
}

/**
 * Discovery. Every chip is a hint, never a visibility widening: the base
 * filters already exclude anyone inactive, undiscoverable, blocked or
 * dismissed, and no chip can re-include them.
 */
export async function discoverPeople(
  viewer: SocialViewer,
  chip: DiscoveryChip,
): Promise<PeopleCard[]> {
  const limit = await rateLimit("peopleDiscovery", viewer.userId);
  if (!limit.success) throw new SocialError("Give us a moment before refreshing again.", 429, "rate_limited", limit.resetSeconds);
  const db = tenantDb(viewer.universityId);
  const excluded = await exclusions(db, viewer);
  const where = baseWhere(excluded);

  let rows: PeopleRow[] = [];
  let reason: DiscoveryReason = { kind: "new", count: 0 };

  if (chip === "department") {
    if (!viewer.departmentId) return [];
    rows = await db.user.findMany({
      where: { ...where, departmentNodeId: viewer.departmentId },
      orderBy: [{ followerCount: "desc" }, { createdAt: "desc" }],
      take: FOLLOW_LIMITS.pageSize,
      select: peopleSelect,
    });
    reason = { kind: "department", count: 0 };
  } else if (chip === "level") {
    rows = await db.user.findMany({
      where: { ...where, level: viewer.level },
      orderBy: [{ followerCount: "desc" }, { createdAt: "desc" }],
      take: FOLLOW_LIMITS.pageSize,
      select: peopleSelect,
    });
    reason = { kind: "level", count: 0 };
  } else if (chip === "communities") {
    const myCommunities = await db.communityMember.findMany({
      where: { userId: viewer.userId, status: "ACTIVE" },
      select: { communityId: true },
    });
    const ids = myCommunities.map((row) => row.communityId);
    if (ids.length === 0) return [];
    const counts = await db.communityMember.groupBy({
      by: ["userId"],
      where: { communityId: { in: ids }, status: "ACTIVE" },
      _count: { communityId: true },
      orderBy: { _count: { communityId: "desc" } },
      take: FOLLOW_LIMITS.pageSize * 2,
    });
    const shared = new Map(counts.map((row) => [row.userId, row._count.communityId]));
    const candidates = await db.user.findMany({
      where: { ...where, id: { in: [...shared.keys()] } },
      orderBy: [{ followerCount: "desc" }, { createdAt: "desc" }],
      take: FOLLOW_LIMITS.pageSize,
      select: peopleSelect,
    });
    rows = candidates;
    reason = { kind: "communities", count: 0 };
    return decorate(rows, shared, "communities", viewer, db);
  } else if (chip === "interests") {
    if (viewer.interests.length === 0) return [];
    rows = await db.user.findMany({
      where: { ...where, interests: { hasSome: viewer.interests } },
      orderBy: [{ followerCount: "desc" }, { createdAt: "desc" }],
      take: FOLLOW_LIMITS.pageSize,
      select: peopleSelect,
    });
    const interests = new Set(viewer.interests.map((item) => item.toLowerCase()));
    return decorate(
      rows,
      new Map(rows.map((row) => [row.id, row.interests.filter((item) => interests.has(item.toLowerCase())).length])),
      "interests",
      viewer,
      db,
    );
  } else {
    rows = await db.user.findMany({
      where: {
        ...where,
        createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: "desc" },
      take: FOLLOW_LIMITS.pageSize,
      select: peopleSelect,
    });
    reason = { kind: "new", count: 0 };
  }

  const following = await followingSet(db, viewer.userId, rows.map((row) => row.id));
  return rows.map((row) => toCard(row, following, reason));
}

async function decorate(
  rows: PeopleRow[],
  counts: Map<string, number>,
  kind: "communities" | "interests",
  viewer: SocialViewer,
  db: TenantClient,
): Promise<PeopleCard[]> {
  const following = await followingSet(db, viewer.userId, rows.map((row) => row.id));
  return rows.map((row) => toCard(row, following, { kind, count: counts.get(row.id) ?? 1 }));
}

async function followingSet(db: TenantClient, viewerId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.follow.findMany({
    where: { followerId: viewerId, followedId: { in: ids } },
    select: { followedId: true },
  });
  return new Set(rows.map((row) => row.followedId));
}

/** People search by name or username, inside the university only. */
export async function searchPeople(viewer: SocialViewer, query: string): Promise<PeopleCard[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const limit = await rateLimit("peopleDiscovery", viewer.userId);
  if (!limit.success) throw new SocialError("Give us a moment before searching again.", 429, "rate_limited", limit.resetSeconds);
  const db = tenantDb(viewer.universityId);
  const excluded = await exclusions(db, viewer);
  const rows = await db.user.findMany({
    where: {
      ...baseWhere(excluded),
      OR: [
        { username: { contains: q.toLowerCase(), mode: "insensitive" } },
        { fullName: { contains: q, mode: "insensitive" } },
      ],
    },
    orderBy: [{ followerCount: "desc" }, { fullName: "asc" }],
    take: FOLLOW_LIMITS.pageSize,
    select: peopleSelect,
  });
  const following = await followingSet(db, viewer.userId, rows.map((row) => row.id));
  return rows
    .filter((row) => isDiscoverable(row))
    .map((row) => toCard(row, following, { kind: "search", count: 0 }));
}

export interface FollowListEntry {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  level: number | null;
  departmentName: string | null;
  isFollowing: boolean;
  isSelf: boolean;
  isMutual: boolean;
}

async function listEdges(
  viewer: SocialViewer,
  targetId: string,
  direction: "followers" | "following",
): Promise<FollowListEntry[]> {
  const db = tenantDb(viewer.universityId);
  const relationships = await loadRelationships(db, viewer.userId);
  const rows = await db.follow.findMany({
    where: direction === "followers" ? { followedId: targetId } : { followerId: targetId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      followerId: true,
      followedId: true,
      follower: {
        select: {
          id: true,
          username: true,
          fullName: true,
          photoUrl: true,
          level: true,
          status: true,
          department: { select: { name: true } },
        },
      },
      followed: {
        select: {
          id: true,
          username: true,
          fullName: true,
          photoUrl: true,
          level: true,
          status: true,
          department: { select: { name: true } },
        },
      },
    },
  });
  const people = rows
    .map((row) => (direction === "followers" ? row.follower : row.followed))
    .filter((person) => (person.status === "VERIFIED" || person.status === "ALUMNI") && !isHiddenAuthor(relationships, person.id, viewer.userId));
  const ids = people.map((person) => person.id);
  const viewerFollowing = await followingSet(db, viewer.userId, ids);
  // People the viewer follows who also follow the viewer.
  const reverse = ids.length
    ? await db.follow.findMany({
        where: { followerId: { in: ids }, followedId: viewer.userId },
        select: { followerId: true },
      })
    : [];
  const mutual = new Set(reverse.map((row) => row.followerId));
  return people.map((person) => ({
    id: person.id,
    username: person.username,
    fullName: person.fullName,
    photoUrl: person.photoUrl,
    level: person.level,
    departmentName: person.department?.name ?? null,
    isFollowing: viewerFollowing.has(person.id),
    isSelf: person.id === viewer.userId,
    isMutual: mutual.has(person.id),
  }));
}

export function listFollowers(viewer: SocialViewer, targetId: string): Promise<FollowListEntry[]> {
  return listEdges(viewer, targetId, "followers");
}

export function listFollowing(viewer: SocialViewer, targetId: string): Promise<FollowListEntry[]> {
  return listEdges(viewer, targetId, "following");
}

/** Ids of everybody the viewer follows, used by the Following feed chip. */
export async function followedIds(db: TenantClient, viewerId: string): Promise<string[]> {
  const rows = await db.follow.findMany({
    where: { followerId: viewerId },
    select: { followedId: true },
  });
  return rows.map((row) => row.followedId);
}
