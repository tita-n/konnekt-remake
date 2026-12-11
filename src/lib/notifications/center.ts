import "server-only";
import type { NotificationCategory } from "@prisma/client";
import type { TenantClient } from "@/lib/db/tenant";
import type { SocialViewer } from "@/lib/services/social";
import { visibleAnnouncementFilter } from "@/lib/domain/announcements";
import { getNotificationPreferences } from "./preferences";
import { CATEGORY_LABELS, type PreferenceShape } from "./catalog";

export interface NotificationActor {
  id: string;
  fullName: string;
  username: string;
  photoUrl: string | null;
}

export interface CenterItem {
  id: string;
  kind: string;
  category: NotificationCategory;
  categoryLabel: string;
  title: string;
  actor: NotificationActor | null;
  createdAt: string;
  read: boolean;
  targetType: string;
  targetId: string;
  /** Personal rows open through the shared resolver route; broadcasts do not. */
  openable: boolean;
  aggregate?: { scope: "LEVEL" | "DEPARTMENT"; count: number; href: string };
  href: string;
}

export interface NotificationCenterPage {
  items: CenterItem[];
  unread: number;
  preferences: PreferenceShape;
}

const MENTION_KINDS = ["MENTION", "REPLY"] as const;

function cursorKey(scope: "LEVEL" | "DEPARTMENT", key: string): string {
  return `audience:${scope}:${key}`;
}

async function loadCursors(db: TenantClient, userId: string, keys: string[]): Promise<Map<string, Date>> {
  if (keys.length === 0) return new Map();
  const rows = await db.notificationCursor.findMany({
    where: { userId, key: { in: keys } },
    select: { key: true, lastSeenAt: true },
  });
  return new Map(rows.map((row) => [row.key, row.lastSeenAt]));
}

async function audienceAggregates(
  db: TenantClient,
  viewer: SocialViewer,
  cursors: Map<string, Date>,
): Promise<CenterItem[]> {
  const departmentPath = viewer.studentPath.slice(0, -1).map(String);
  const level = viewer.level;
  const departmentKey = cursorKey("DEPARTMENT", viewer.departmentId);
  const levelKey = cursorKey("LEVEL", `${level}`);
  // First visit shows the last seven days, never "every post since launch".
  const fallback = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const departmentSince = cursors.get(departmentKey) ?? fallback;
  const levelSince = cursors.get(levelKey) ?? fallback;

  const [levelCount, departmentCount, levelLast, departmentLast] = await Promise.all([
    db.post.count({
      where: {
        status: "ACTIVE",
        audienceKind: "LEVEL",
        audiencePath: { equals: departmentPath },
        audienceLevels: { has: level },
        createdAt: { gt: levelSince },
      },
    }),
    db.post.count({
      where: {
        status: "ACTIVE",
        audienceKind: "DEPARTMENT",
        audiencePath: { equals: departmentPath },
        createdAt: { gt: departmentSince },
      },
    }),
    db.post.findFirst({
      where: { status: "ACTIVE", audienceKind: "LEVEL", audiencePath: { equals: departmentPath }, audienceLevels: { has: level } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    db.post.findFirst({
      where: { status: "ACTIVE", audienceKind: "DEPARTMENT", audiencePath: { equals: departmentPath } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
  ]);

  const items: CenterItem[] = [];
  if (levelLast && levelCount > 0) {
    items.push({
      id: `audience:level:${level}`,
      kind: "AUDIENCE_POSTS",
      category: "AUDIENCE_POSTS",
      categoryLabel: CATEGORY_LABELS.AUDIENCE_POSTS,
      title: `${levelCount} new ${levelCount === 1 ? "post" : "posts"} in your level`,
      actor: null,
      createdAt: levelLast.createdAt.toISOString(),
      read: cursors.has(levelKey) ? levelLast.createdAt <= levelSince : false,
      targetType: "Audience",
      targetId: `level:${level}`,
      openable: false,
      aggregate: { scope: "LEVEL", count: levelCount, href: "/pulse?filter=level" },
      href: "/pulse?filter=level",
    });
  }
  if (departmentLast && departmentCount > 0) {
    items.push({
      id: `audience:department:${viewer.departmentId}`,
      kind: "AUDIENCE_POSTS",
      category: "AUDIENCE_POSTS",
      categoryLabel: CATEGORY_LABELS.AUDIENCE_POSTS,
      title: `New posts in your department`,
      actor: null,
      createdAt: departmentLast.createdAt.toISOString(),
      read: cursors.has(departmentKey) ? departmentLast.createdAt <= departmentSince : false,
      targetType: "Audience",
      targetId: "department",
      openable: false,
      aggregate: { scope: "DEPARTMENT", count: departmentCount, href: "/pulse?filter=department" },
      href: "/pulse?filter=department",
    });
  }
  return items;
}

async function announcements(
  db: TenantClient,
  viewer: SocialViewer,
  cursors: Map<string, Date>,
): Promise<CenterItem[]> {
  const since = cursors.get("announcements") ?? null;
  const rows = await db.announcement.findMany({
    where: { ...visibleAnnouncementFilter(viewer.studentPath), officialAccount: { status: "ACTIVE" } },
    orderBy: { publishedAt: "desc" },
    take: 15,
    select: {
      id: true,
      title: true,
      publishedAt: true,
      critical: true,
      officialAccount: { select: { id: true, name: true, avatarPublicId: true } },
    },
  });
  return rows.map((row) => ({
    id: `announcement:${row.id}`,
    kind: "ANNOUNCEMENT",
    category: "ANNOUNCEMENTS" as NotificationCategory,
    categoryLabel: CATEGORY_LABELS.ANNOUNCEMENTS,
    title: row.title,
    actor: null,
    createdAt: (row.publishedAt ?? new Date()).toISOString(),
    read: since ? (row.publishedAt ?? new Date()) <= since : false,
    targetType: "Announcement",
    targetId: row.id,
    openable: false,
    href: `/official/a/${row.id}`,
  }));
}

/** Load the center AND filter items whose target the viewer can no longer see. */
export async function loadNotificationCenter(
  viewer: SocialViewer,
  tab: "all" | "mentions" = "all",
): Promise<NotificationCenterPage> {
  const { tenantDb } = await import("@/lib/db/tenant");
  const db = tenantDb(viewer.universityId);
  const prefs = await getNotificationPreferences(db, viewer.userId, viewer.timezone);
  const keys = ["announcements", cursorKey("LEVEL", `${viewer.level}`), cursorKey("DEPARTMENT", viewer.departmentId)];
  const cursors = await loadCursors(db, viewer.userId, keys);

  const rows = await db.notification.findMany({
    where: {
      userId: viewer.userId,
      dismissedAt: null,
      expiresAt: { gt: new Date() },
      ...(tab === "mentions" ? { kind: { in: [...MENTION_KINDS] } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 80,
    select: {
      id: true,
      kind: true,
      category: true,
      title: true,
      targetType: true,
      targetId: true,
      targetUrl: true,
      readAt: true,
      createdAt: true,
      actor: { select: { id: true, fullName: true, username: true, photoUrl: true } },
    },
  });

  const visible = await filterVisibleRows(db, viewer, rows);
  const items: CenterItem[] = visible.map((row) => ({
    id: row.id,
    kind: row.kind,
    category: row.category,
    categoryLabel: CATEGORY_LABELS[row.category],
    title: row.title,
    actor: row.actor,
    createdAt: row.createdAt.toISOString(),
    read: Boolean(row.readAt),
    targetType: row.targetType,
    targetId: row.targetId,
    openable: true,
    href: row.targetUrl ?? hrefFor(row.targetType, row.targetId),
  }));

  if (tab === "all") {
    items.push(...(await announcements(db, viewer, cursors)));
    items.push(...(await audienceAggregates(db, viewer, cursors)));
    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id.localeCompare(b.id)));
  }
  const [personalUnread, announcementUnread, aggregateItems] = await Promise.all([
    db.notification.count({
      where: { userId: viewer.userId, readAt: null, dismissedAt: null, expiresAt: { gt: new Date() } },
    }),
    db.announcement.count({
      where: {
        ...visibleAnnouncementFilter(viewer.studentPath),
        officialAccount: { status: "ACTIVE" },
        ...(cursors.get("announcements") ? { publishedAt: { gt: cursors.get("announcements") } } : {}),
      },
    }),
    audienceAggregates(db, viewer, cursors),
  ]);
  const aggregateUnread = aggregateItems.filter((item) => !item.read).length;
  return {
    items,
    unread: personalUnread + announcementUnread + aggregateUnread,
    preferences: prefs,
  };
}

/** Fast bell count: personal unread plus the aggregate/announcement cursors. */
export async function unreadNotificationCount(db: TenantClient, viewer: SocialViewer): Promise<number> {
  const keys = ["announcements", cursorKey("LEVEL", `${viewer.level}`), cursorKey("DEPARTMENT", viewer.departmentId)];
  const cursors = await loadCursors(db, viewer.userId, keys);
  const departmentPath = viewer.studentPath.slice(0, -1).map(String);
  const fallback = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [personal, announcementUnread, levelUnread, departmentUnread] = await Promise.all([
    db.notification.count({
      where: { userId: viewer.userId, readAt: null, dismissedAt: null, expiresAt: { gt: new Date() } },
    }),
    db.announcement.count({
      where: {
        ...visibleAnnouncementFilter(viewer.studentPath),
        officialAccount: { status: "ACTIVE" },
        ...(cursors.get("announcements") ? { publishedAt: { gt: cursors.get("announcements") } } : {}),
      },
    }),
    db.post.count({
      where: {
        status: "ACTIVE",
        audienceKind: "LEVEL",
        audiencePath: { equals: departmentPath },
        audienceLevels: { has: viewer.level },
        createdAt: { gt: cursors.get(cursorKey("LEVEL", `${viewer.level}`)) ?? fallback },
      },
    }),
    db.post.count({
      where: {
        status: "ACTIVE",
        audienceKind: "DEPARTMENT",
        audiencePath: { equals: departmentPath },
        createdAt: { gt: cursors.get(cursorKey("DEPARTMENT", viewer.departmentId)) ?? fallback },
      },
    }),
  ]);
  return personal + announcementUnread + (levelUnread > 0 ? 1 : 0) + (departmentUnread > 0 ? 1 : 0);
}

export function hrefFor(targetType: string, targetId: string): string {
  switch (targetType) {
    case "Post":
      return `/p/${targetId}`;
    case "Profile":
      return `/profile/${targetId}`;
    case "Conversation":
      return `/inbox/${targetId}`;
    case "Event":
      return `/events/${targetId}`;
    case "Community":
      return `/c/${targetId}`;
    case "Announcement":
      return `/official/a/${targetId}`;
    case "Status":
      return "/notifications";
    case "Audience":
      return targetId.startsWith("level:") ? "/pulse?filter=level" : "/pulse?filter=department";
    default:
      return "/notifications";
  }
}

type Row = {
  id: string;
  kind: string;
  targetType: string;
  targetId: string;
  actor: { id: string } | null;
  createdAt: Date;
  readAt: Date | null;
};

/**
 * Open-time visibility. A queued item is already filtered at send time, but a
 * student may block the actor or leave the community before opening the center.
 */
export async function filterVisibleRows<T extends Row>(db: TenantClient, viewer: SocialViewer, rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const actorIds = [...new Set(rows.map((row) => row.actor?.id).filter((id): id is string => Boolean(id)))];
  const [blocks, blocksBy, mutes] = await Promise.all([
    db.block.findMany({ where: { userId: viewer.userId, blockedUserId: { in: actorIds } }, select: { blockedUserId: true } }),
    db.block.findMany({ where: { blockedUserId: viewer.userId, userId: { in: actorIds } }, select: { userId: true } }),
    db.mute.findMany({ where: { userId: viewer.userId, mutedUserId: { in: actorIds } }, select: { mutedUserId: true } }),
  ]);
  const hidden = new Set<string>([
    ...blocks.map((row) => row.blockedUserId),
    ...blocksBy.map((row) => row.userId),
    ...mutes.map((row) => row.mutedUserId),
  ]);

  const postIds = rows.filter((row) => row.targetType === "Post").map((row) => row.targetId);
  const conversationIds = rows.filter((row) => row.targetType === "Conversation").map((row) => row.targetId);
  const eventIds = rows.filter((row) => row.targetType === "Event").map((row) => row.targetId);
  const communitySlugs = rows.filter((row) => row.targetType === "Community").map((row) => row.targetId);
  const [posts, conversations, events, communities] = await Promise.all([
    postIds.length
      ? db.post.findMany({
          where: { id: { in: postIds } },
          select: {
            id: true,
            status: true,
            authorId: true,
            communityId: true,
            audienceKind: true,
            audiencePath: true,
            audienceLevels: true,
          },
        })
      : [],
    conversationIds.length
      ? db.conversationMember.findMany({
          where: {
            userId: viewer.userId,
            conversationId: { in: conversationIds },
            state: { in: ["ACTIVE", "REQUESTED"] },
          },
          select: { conversationId: true, mutedUntil: true, state: true },
        })
      : [],
    eventIds.length
      ? db.event.findMany({ where: { id: { in: eventIds } }, select: { id: true, status: true } })
      : [],
    communitySlugs.length
      ? db.community.findMany({ where: { slug: { in: communitySlugs } }, select: { id: true, slug: true, status: true } })
      : [],
  ]);
  const postById = new Map(posts.map((post) => [post.id, post]));
  const conversationById = new Map(conversations.map((row) => [row.conversationId, row]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  const communityBySlug = new Map(communities.map((community) => [community.slug, community]));
  const communityIds = posts.map((post) => post.communityId).filter((id): id is string => Boolean(id));
  const { loadCommunityAccessMap } = await import("@/lib/services/community-access");
  const accessMap = await loadCommunityAccessMap(db, viewer.userId, communityIds);
  const { canSeePostInCommunity } = await import("@/lib/domain/posts");

  return rows.filter((row) => {
    if (row.actor && hidden.has(row.actor.id)) return false;
    if (row.targetType === "Post") {
      const post = postById.get(row.targetId);
      if (!post || post.status !== "ACTIVE") return false;
      if (post.authorId === viewer.userId) return true;
      const access = post.communityId ? accessMap.get(post.communityId) ?? null : null;
      return canSeePostInCommunity(viewer.studentPath, post, access);
    }
    if (row.targetType === "Conversation") {
      const member = conversationById.get(row.targetId);
      if (!member) return false;
      if (member.state !== "ACTIVE" && !(row.kind === "MESSAGE_REQUEST" && member.state === "REQUESTED")) {
        return false;
      }
      return !member.mutedUntil || member.mutedUntil.getTime() <= Date.now();
    }
    if (row.targetType === "Event") {
      const event = eventById.get(row.targetId);
      return Boolean(event && event.status !== "REMOVED");
    }
    if (row.targetType === "Community") {
      const community = communityBySlug.get(row.targetId);
      return Boolean(community && community.status !== "DELETED");
    }
    return true;
  });
}

/**
 * Opening a target by any route marks the related personal notifications read.
 * Idempotent: only unread rows are touched.
 */
export async function markTargetNotificationsRead(
  db: TenantClient,
  viewer: { userId: string },
  targetType: string,
  targetId: string,
): Promise<void> {
  await db.notification.updateMany({
    where: { userId: viewer.userId, targetType, targetId, readAt: null },
    data: { readAt: new Date() },
  });
}

/** Mark personal rows read and advance the aggregate cursors. */
export async function markNotificationsRead(
  db: TenantClient,
  viewer: SocialViewer,
  input: { ids?: string[]; all?: boolean; includeAggregates?: boolean },
): Promise<void> {
  const now = new Date();
  if (input.all) {
    await db.notification.updateMany({
      where: { userId: viewer.userId, readAt: null, dismissedAt: null },
      data: { readAt: now },
    });
  } else if (input.ids?.length) {
    await db.notification.updateMany({
      where: { userId: viewer.userId, id: { in: input.ids }, readAt: null },
      data: { readAt: now },
    });
  }
  if (input.includeAggregates) {
    const keys = ["announcements", cursorKey("LEVEL", `${viewer.level}`), cursorKey("DEPARTMENT", viewer.departmentId)];
    for (const key of keys) {
      await db.notificationCursor.upsert({
        where: { userId_key: { userId: viewer.userId, key } },
        create: { universityId: viewer.universityId, userId: viewer.userId, key, lastSeenAt: now },
        update: { lastSeenAt: now },
      });
    }
  }
}

export async function dismissNotification(db: TenantClient, viewer: SocialViewer, id: string): Promise<void> {
  await db.notification.updateMany({
    where: { id, userId: viewer.userId },
    data: { dismissedAt: new Date() },
  });
}

/** Turn off the category behind one row, without touching mandatory ones. */
export async function muteCategoryFromRow(
  db: TenantClient,
  viewer: SocialViewer,
  notificationId: string,
): Promise<{ category: NotificationCategory | null }> {
  const row = await db.notification.findFirst({
    where: { id: notificationId, userId: viewer.userId },
    select: { category: true },
  });
  if (!row) return { category: null };
  const { MANDATORY_CATEGORIES } = await import("./catalog");
  if (MANDATORY_CATEGORIES.has(row.category)) return { category: row.category };
  const field =
    row.category === "REPLIES_MENTIONS"
      ? "repliesMentions"
      : row.category === "NEW_FOLLOWERS"
        ? "newFollowers"
        : row.category === "MESSAGES"
          ? "messages"
          : row.category === "EVENT_REMINDERS"
            ? "eventReminders"
            : row.category === "COMMUNITY"
              ? "community"
              : row.category === "ANNOUNCEMENTS"
                ? "announcements"
                : row.category === "AUDIENCE_POSTS"
                  ? "audiencePosts"
                  : null;
  if (field) {
    const current = await getNotificationPreferences(db, viewer.userId);
    await db.notificationPreference.upsert({
      where: { userId: viewer.userId },
      create: { universityId: viewer.universityId, userId: viewer.userId, ...current, [field]: false },
      update: { [field]: false },
    });
  }
  return { category: row.category };
}
