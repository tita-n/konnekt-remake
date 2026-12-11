import "server-only";
import type { Notification, NotificationOutbox } from "@prisma/client";
import { tenantDb, type TenantClient } from "@/lib/db/tenant";
import { canSeePostInCommunity } from "@/lib/domain/posts";
import { canSeeAudience } from "@/lib/domain/audience";
import { canViewCommunityContent } from "@/lib/domain/community";
import { loadCommunityAccessMap } from "@/lib/services/community-access";
import type { StudentPath } from "@/lib/domain/academic";
import {
  buildPushPayload,
  categoryAllowsInApp,
  categoryAllowsPush,
  collapseTag,
  DAILY_PUSH_CAPS,
  isQuietNow,
  MENTION_RECIPIENT_CAP,
  NOTIFICATION_RETENTION_DAYS,
  notificationTargetUrl,
  pushLane,
  quietHoursExempt,
  UNREAD_CAP,
} from "./catalog";
import { getNotificationPreferences } from "./preferences";
import type { NotificationPayload } from "./producers";
import { endpointHash, pushConfigured, recordDelivery, sendPushToSubscription, type PushOutcome } from "@/lib/push/web-push";

type OutboxRow = NotificationOutbox;

interface RecipientContext {
  id: string;
  status: string;
  studentPath: StudentPath;
  universityTimezone: string;
}

function parsePayload(row: OutboxRow): (NotificationPayload & { actorName?: string | null }) | null {
  if (!row.payload || typeof row.payload !== "object") return null;
  const payload = row.payload as unknown as NotificationPayload & { actorName?: string | null };
  if (!Array.isArray(payload.recipients)) return null;
  return payload;
}

function studentPathOf(user: {
  university: { path: string } | null;
  department: { path: string | null } | null;
  level: number | null;
}): StudentPath {
  // Stored paths are the canonical audience input; a viewer without one sees
  // nothing, exactly like the feeds.
  const path = user.department?.path ?? user.university?.path;
  if (!path) return [];
  const segments = path.split("/").filter(Boolean);
  if (user.level !== null) segments.push(String(user.level));
  return segments;
}

/** Recipients that still exist, are active, and are not the actor. */
async function loadRecipients(
  db: TenantClient,
  ids: string[],
  actorId: string | null,
): Promise<Map<string, RecipientContext>> {
  const unique = [...new Set(ids)].filter((id) => id && id !== actorId);
  if (unique.length === 0) return new Map();
  const rows = await db.user.findMany({
    // Verification and moderation outcomes must reach accounts that are not
    // currently active (PENDING, REJECTED, SUSPENDED); every other kind is
    // filtered back to VERIFIED/ALUMNI in stillVisible.
    where: { id: { in: unique }, status: { not: "DELETED_PENDING" } },
    select: {
      id: true,
      status: true,
      level: true,
      university: { select: { timezone: true } },
      department: { select: { path: true } },
    },
  });
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        status: row.status,
        studentPath: studentPathOf({ university: null, department: row.department, level: row.level }),
        universityTimezone: row.university.timezone ?? "Africa/Lagos",
      },
    ]),
  );
}

async function loadRelationshipsFor(
  db: TenantClient,
  recipients: string[],
  actorId: string | null,
): Promise<{ blocked: Set<string>; muted: Set<string> }> {
  if (!actorId || recipients.length === 0) return { blocked: new Set(), muted: new Set() };
  const [blocks, mutes] = await Promise.all([
    db.block.findMany({
      where: {
        OR: [
          { userId: { in: recipients }, blockedUserId: actorId },
          { userId: actorId, blockedUserId: { in: recipients } },
        ],
      },
      select: { userId: true, blockedUserId: true },
    }),
    db.mute.findMany({
      where: { userId: { in: recipients }, mutedUserId: actorId },
      select: { userId: true },
    }),
  ]);
  const blocked = new Set<string>();
  for (const block of blocks) {
    blocked.add(block.userId === actorId ? block.blockedUserId : block.userId);
  }
  return { blocked, muted: new Set(mutes.map((row) => row.userId)) };
}

/**
 * Send-time authorization. Re-checking here, not only at the producer, is what
 * stops a queued item from reaching someone who has since blocked the actor,
 * left the community or lost access to the conversation.
 */
async function stillVisible(
  db: TenantClient,
  row: OutboxRow,
  payload: NotificationPayload,
  recipient: RecipientContext,
  relationships: { blocked: Set<string>; muted: Set<string> },
): Promise<boolean> {
  if (relationships.blocked.has(recipient.id) || relationships.muted.has(recipient.id)) return false;
  if (row.kind === "MODERATION_SUSPENSION" || row.kind === "MODERATION_CONTENT_REMOVED") return true;
  const accountNotice =
    row.kind.startsWith("MODERATION_") || row.kind === "VERIFICATION_DECISION";
  if (!accountNotice && recipient.status !== "VERIFIED" && recipient.status !== "ALUMNI") return false;

  if (row.kind === "MESSAGE" || row.kind === "MESSAGE_REQUEST") {
    if (!payload.conversationId) return false;
    const member = await db.conversationMember.findFirst({
      where: {
        conversationId: payload.conversationId,
        userId: recipient.id,
        // A request notification must reach the recipient who has not accepted
        // yet; that is the only way they hear about it.
        state: row.kind === "MESSAGE_REQUEST" ? { in: ["ACTIVE", "REQUESTED"] } : "ACTIVE",
      },
      select: { mutedUntil: true },
    });
    if (!member) return false;
    if (member.mutedUntil && member.mutedUntil.getTime() > Date.now()) return false;
    return true;
  }

  if (row.kind === "MENTION" || row.kind === "REPLY") {
    if (!payload.postId) return false;
    const post = await db.post.findFirst({
      where: { id: payload.postId },
      select: {
        id: true,
        status: true,
        authorId: true,
        audienceKind: true,
        audiencePath: true,
        audienceLevels: true,
        communityId: true,
      },
    });
    if (!post || post.status !== "ACTIVE") return false;
    if (post.authorId === recipient.id) return true;
    const access = post.communityId
      ? (await loadCommunityAccessMap(db, recipient.id, [post.communityId])).get(post.communityId) ?? null
      : null;
    return canSeePostInCommunity(recipient.studentPath, post, access);
  }

  if (row.kind.startsWith("EVENT_")) {
    if (!payload.eventId) return false;
    const event = await db.event.findFirst({
      where: { id: payload.eventId },
      select: { id: true, status: true, audienceKind: true, audiencePath: true, audienceLevels: true },
    });
    if (!event || event.status === "REMOVED") return false;
    if (row.kind === "EVENT_REMINDER_HOUR" || row.kind === "EVENT_REMINDER_START") {
      if (event.status !== "SCHEDULED") return false;
      const rsvp = await db.eventRsvp.findFirst({
        where: { eventId: event.id, userId: recipient.id, status: { in: ["GOING", "INTERESTED"] } },
        select: { id: true },
      });
      if (!rsvp) return false;
    }
    if (event.audienceKind === "PUBLIC") return true;
    const level = recipient.studentPath[recipient.studentPath.length - 1];
    if (event.audienceLevels.length > 0 && !event.audienceLevels.includes(Number(level))) return false;
    const path = recipient.studentPath.map(String);
    return event.audiencePath.every((segment, index) => path[index] === String(segment));
  }

  if (row.kind.startsWith("COMMUNITY_")) {
    if (!payload.communityId) return true;
    // Membership outcomes and invites must reach the student even though they
    // cannot read the community's content yet (or any more).
    if (
      row.kind === "COMMUNITY_INVITE" ||
      row.kind === "COMMUNITY_JOIN_APPROVED" ||
      row.kind === "COMMUNITY_JOIN_DECLINED"
    ) {
      const community = await db.community.findFirst({
        where: { id: payload.communityId },
        select: { status: true },
      });
      return Boolean(community && community.status !== "DELETED");
    }
    const access = (await loadCommunityAccessMap(db, recipient.id, [payload.communityId])).get(payload.communityId);
    if (!access) return false;
    return canViewCommunityContent(access);
  }

  return true;
}

async function previewText(db: TenantClient, payload: NotificationPayload): Promise<string | null> {
  if (payload.preview) return payload.preview;
  if (payload.messageId) {
    const message = await db.message.findFirst({
      where: { id: payload.messageId, deletedForAll: false },
      select: { body: true, kind: true },
    });
    if (!message) return null;
    return message.kind === "TEXT" ? message.body : "Sent a photo";
  }
  if (payload.postId) {
    const post = await db.post.findFirst({ where: { id: payload.postId }, select: { body: true } });
    return post?.body.slice(0, 120) ?? null;
  }
  return null;
}

/** Claim a push slot before sending, so a burst can never exceed the cap. */
async function takePushBudget(
  db: TenantClient,
  universityId: string,
  userId: string,
  lane: "standard" | "direct",
  day: string,
): Promise<boolean> {
  const row = await db.pushBudget.upsert({
    where: { userId_day_lane: { userId, day, lane } },
    create: { universityId, userId, day, lane, count: 1 },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  if (row.count <= DAILY_PUSH_CAPS[lane]) return true;
  await db.pushBudget.update({
    where: { userId_day_lane: { userId, day, lane } },
    data: { count: { decrement: 1 } },
  });
  return false;
}

async function deliverPush(
  db: TenantClient,
  row: OutboxRow,
  payload: NotificationPayload,
  notification: Notification & { actorName?: string | null },
  recipient: RecipientContext,
): Promise<PushOutcome[]> {
  if (!pushConfigured()) return [];
  const prefs = await getNotificationPreferences(db, recipient.id, recipient.universityTimezone);
  if (!categoryAllowsPush(prefs, row.category, Boolean(payload.critical))) return [];
  const critical = Boolean(payload.critical) || row.kind === "MODERATION_SUSPENSION" || row.kind === "MODERATION_CONTENT_REMOVED";
  if (!critical && isQuietNow(prefs, new Date())) return [];
  const lane = pushLane(row.kind, critical);
  const day = new Date().toISOString().slice(0, 10);
  if (lane !== "critical") {
    const slot = await takePushBudget(db, row.universityId, recipient.id, lane, day);
    if (!slot) return [];
  }
  const subscriptions = await db.pushSubscription.findMany({
    where: { userId: recipient.id, failureCount: { lt: 5 } },
    select: { id: true, endpoint: true, keysEncrypted: true },
    take: 5,
  });
  if (subscriptions.length === 0) return [];
  const title = payload.completeTitle
    ? payload.title
    : `${notification.actorName ?? "Someone"} ${payload.title}`;
  const preview = prefs.showPreviews ? await previewText(db, payload) : null;
  const tag = collapseTag({
    kind: row.kind,
    targetType: payload.targetType,
    targetId: payload.targetId,
    conversationId: payload.conversationId,
    eventId: payload.eventId,
  });
  const wire = buildPushPayload({
    kind: row.kind,
    title,
    targetType: payload.targetType,
    targetId: payload.targetId,
    // The service worker opens the same resolver route as the in-app list, so
    // a push click marks the row read and degrades identically when gone.
    targetUrl: `/notifications/open/${notification.id}`,
    showPreviews: prefs.showPreviews,
    preview,
    critical,
    tag,
  });
  const outcomes: PushOutcome[] = [];
  for (const subscription of subscriptions) {
    const outcome = await sendPushToSubscription(subscription, wire, {
      tag,
      urgency: critical ? "high" : "normal",
    });
    outcomes.push(outcome);
    if (outcome === "sent") {
      await db.pushSubscription.update({
        where: { id: subscription.id },
        data: { lastSuccessAt: new Date(), failureCount: 0 },
      });
    } else if (outcome === "pruned") {
      await db.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
    } else if (outcome === "failed") {
      await db.pushSubscription.update({
        where: { id: subscription.id },
        data: { failureCount: { increment: 1 } },
      });
    }
  }
  await recordDelivery(db, row.universityId, outcomes);
  return outcomes;
}

async function createNotificationRow(
  db: TenantClient,
  row: OutboxRow,
  payload: NotificationPayload,
  recipient: RecipientContext,
  title: string,
): Promise<(Notification & { actorName?: string | null }) | null> {
  const now = new Date();
  const collapseKey = payload.conversationId
    ? `conversation:${payload.conversationId}`
    : payload.eventId
      ? `event:${payload.eventId}`
      : null;
  if (collapseKey && (row.kind === "MESSAGE" || row.kind === "MESSAGE_REQUEST")) {
    // One unread row per conversation, not one per message.
    await db.notification.deleteMany({
      where: { userId: recipient.id, collapseKey, readAt: null },
    });
  }
  try {
    const created = await db.notification.create({
      data: {
        universityId: row.universityId,
        userId: recipient.id,
        actorId: row.actorId,
        kind: row.kind,
        category: row.category,
        title,
        targetType: payload.targetType,
        targetId: payload.targetId,
        targetUrl: payload.targetUrl ?? null,
        dedupeKey: `${row.dedupeKey}:${recipient.id}`,
        collapseKey,
        expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000),
      },
      select: {
        id: true,
        universityId: true,
        userId: true,
        actorId: true,
        kind: true,
        category: true,
        title: true,
        body: true,
        targetType: true,
        targetId: true,
        dedupeKey: true,
        collapseKey: true,
        targetUrl: true,
        readAt: true,
        dismissedAt: true,
        pushedAt: true,
        createdAt: true,
        expiresAt: true,
        actor: { select: { fullName: true } },
      },
    });
    // Cap unread rows: drop the oldest beyond the limit.
    const unread = await db.notification.count({ where: { userId: recipient.id, readAt: null, dismissedAt: null } });
    if (unread > UNREAD_CAP) {
      const oldest = await db.notification.findMany({
        where: { userId: recipient.id, readAt: null, dismissedAt: null },
        orderBy: { createdAt: "asc" },
        take: unread - UNREAD_CAP,
        select: { id: true },
      });
      if (oldest.length) {
        await db.notification.updateMany({ where: { id: { in: oldest.map((item) => item.id) } }, data: { dismissedAt: now } });
      }
    }
    return Object.assign(created, { actorName: created.actor?.fullName ?? null });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}

/** Announcement pushes: audience-expanded, push-only, never stored per user. */
async function deliverBroadcast(
  db: TenantClient,
  row: OutboxRow,
  payload: NotificationPayload,
): Promise<{ delivered: number }> {
  if (!payload.broadcast || !pushConfigured()) {
    await db.notificationOutbox.update({ where: { id: row.id }, data: { status: "DONE", processedAt: new Date() } });
    return { delivered: 0 };
  }
  const announcement = await db.announcement.findFirst({
    where: { id: payload.broadcast.announcementId, status: "PUBLISHED" },
    select: { id: true, title: true, critical: true },
  });
  if (!announcement) {
    await db.notificationOutbox.update({ where: { id: row.id }, data: { status: "DONE", processedAt: new Date() } });
    return { delivered: 0 };
  }
  const critical = Boolean(payload.broadcast.critical || announcement.critical);
  let cursor: string | undefined;
  let delivered = 0;
  for (let page = 0; page < 5; page += 1) {
    const users = await db.user.findMany({
      where: { status: { in: ["VERIFIED", "ALUMNI"] } },
      select: { id: true, level: true, department: { select: { path: true } } },
      orderBy: { id: "asc" },
      take: 1000,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (users.length === 0) break;
    cursor = users[users.length - 1]!.id;
    for (const user of users) {
      if (user.id === row.actorId) continue;
      const path = user.department?.path?.split("/").filter(Boolean) ?? [];
      if (user.level !== null) path.push(String(user.level));
      if (
        !canSeeAudience(path, {
          path: payload.broadcast.audiencePath,
          levels: payload.broadcast.audienceLevels,
        })
      ) {
        continue;
      }
      const prefs = await getNotificationPreferences(db, user.id);
      if (!categoryAllowsPush(prefs, "ANNOUNCEMENTS", critical)) continue;
      if (!critical && isQuietNow(prefs, new Date())) continue;
      const subscriptions = await db.pushSubscription.findMany({
        where: { userId: user.id, failureCount: { lt: 5 } },
        select: { id: true, endpoint: true, keysEncrypted: true },
        take: 5,
      });
      if (subscriptions.length === 0) continue;
      const tag = `konnekt-announcement-${announcement.id}`;
      const wire = buildPushPayload({
        kind: "ANNOUNCEMENT",
        title: announcement.title,
        targetType: "Announcement",
        targetId: announcement.id,
        targetUrl: notificationTargetUrl("Announcement", announcement.id),
        showPreviews: false,
        critical,
        tag,
      });
      const outcomes: PushOutcome[] = [];
      for (const subscription of subscriptions) {
        const outcome = await sendPushToSubscription(subscription, wire, {
          tag,
          urgency: critical ? "high" : "normal",
        });
        outcomes.push(outcome);
        if (outcome === "sent") delivered += 1;
        if (outcome === "pruned") {
          await db.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
        }
      }
      await recordDelivery(db, universityIdOf(row), outcomes);
    }
  }
  await db.notificationOutbox.update({
    where: { id: row.id },
    data: { status: "DONE", processedAt: new Date() },
  });
  return { delivered };
}

function universityIdOf(row: OutboxRow): string {
  return row.universityId;
}

/** Deliver one outbox row. Idempotent: a second call cannot duplicate rows. */
export async function deliverOutboxRow(db: TenantClient, row: OutboxRow): Promise<{ delivered: number }> {
  const payload = parsePayload(row);
  if (payload?.broadcast) return deliverBroadcast(db, row, payload);
  if (!payload) {
    await db.notificationOutbox.update({ where: { id: row.id }, data: { status: "FAILED", lastError: "invalid payload" } });
    return { delivered: 0 };
  }
  const recipients = await loadRecipients(db, payload.recipients.slice(0, row.kind === "MENTION" ? MENTION_RECIPIENT_CAP : 500), row.actorId);
  const actor = row.actorId
    ? await db.user.findFirst({ where: { id: row.actorId }, select: { fullName: true } })
    : null;
  const actorName = payload.actorName ?? actor?.fullName ?? null;
  const relationships = await loadRelationshipsFor(db, [...recipients.keys()], row.actorId);
  let delivered = 0;
  for (const recipient of recipients.values()) {
    if (!(await stillVisible(db, row, payload, recipient, relationships))) continue;
    const prefs = await getNotificationPreferences(db, recipient.id, recipient.universityTimezone);
    if (!categoryAllowsInApp(prefs, row.category, Boolean(payload.critical))) continue;
    const title = payload.completeTitle ? payload.title : payload.title;
    const notification = await createNotificationRow(db, row, payload, recipient, title);
    if (!notification) continue;
    delivered += 1;
    const outcomes = await deliverPush(db, row, payload, { ...notification, actorName }, recipient);
    if (outcomes.includes("sent")) {
      await db.notification.update({ where: { id: notification.id }, data: { pushedAt: new Date() } });
    }
  }
  await db.notificationOutbox.update({
    where: { id: row.id },
    data: { status: "DONE", processedAt: new Date(), lastError: null },
  });
  return { delivered };
}

/**
 * Process pending rows for one university. The conditional claim is the
 * idempotency guard under concurrent dispatcher runs.
 */
export async function runNotificationDispatcher(
  universityId: string,
  options: { limit?: number; now?: Date; outboxIds?: string[] } = {},
): Promise<{ processed: number; delivered: number; failed: number }> {
  const db = tenantDb(universityId);
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const rows = await db.notificationOutbox.findMany({
    where: {
      ...(options.outboxIds ? { id: { in: options.outboxIds } } : {}),
      status: "PENDING",
      scheduledFor: { lte: now },
    },
    orderBy: { scheduledFor: "asc" },
    take: limit,
  });
  let processed = 0;
  let delivered = 0;
  let failed = 0;
  for (const row of rows) {
    const claimed = await db.notificationOutbox.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: { status: "PROCESSING", lockedAt: now, attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) continue;
    try {
      const result = await deliverOutboxRow(db, { ...row, status: "PROCESSING" });
      delivered += result.delivered;
      processed += 1;
    } catch {
      failed += 1;
      await db.notificationOutbox
        .update({
          where: { id: row.id },
          data: {
            status: row.attempts >= 4 ? "FAILED" : "PENDING",
            lockedAt: null,
            lastError: "delivery failed",
          },
        })
        .catch(() => undefined);
    }
  }
  return { processed, delivered, failed };
}

/** Opportunistic small-batch delivery after a producing request. */
export async function dispatchSoon(universityId: string, outboxIds: string[]): Promise<void> {
  if (outboxIds.length === 0) return;
  await runNotificationDispatcher(universityId, { outboxIds, limit: outboxIds.length }).catch(() => undefined);
}

export { endpointHash };

/**
 * Audience aggregates, run by the scheduler. One push per scope per 30
 * minutes, only to students whose settings enabled that scope, and only when
 * they are outside quiet hours. No per-recipient notification row is written.
 */
export async function dispatchAudienceAggregates(
  universityId: string,
  options: { now?: Date; limitPerScope?: number } = {},
): Promise<{ scopes: number; pushes: number }> {
  if (!pushConfigured()) return { scopes: 0, pushes: 0 };
  const db = tenantDb(universityId);
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - 30 * 60 * 1000);
  const counters = await db.audiencePostCounter.findMany({
    where: {
      lastPostAt: { lte: now },
      OR: [{ lastPushedAt: null }, { lastPushedAt: { lt: cutoff } }],
    },
    orderBy: { lastPostAt: "asc" },
    take: 50,
  });
  let scopes = 0;
  let pushes = 0;
  for (const counter of counters) {
    if (counter.lastPostAt <= (counter.lastPushedAt ?? new Date(0))) continue;
    const claimed = await db.audiencePostCounter.updateMany({
      where: {
        id: counter.id,
        OR: [{ lastPushedAt: null }, { lastPushedAt: { lt: cutoff } }],
      },
      data: { lastPushedAt: now },
    });
    if (claimed.count !== 1) continue;
    const recipients = await db.user.findMany({
      where: {
        status: { in: ["VERIFIED", "ALUMNI"] },
        ...(counter.scope === "LEVEL"
          ? { departmentNodeId: counter.departmentNodeId, level: counter.level }
          : { departmentNodeId: counter.departmentNodeId }),
      },
      select: { id: true, level: true, university: { select: { timezone: true } } },
      take: Math.min(Math.max(options.limitPerScope ?? 500, 1), 500),
    });
    if (recipients.length === 0) continue;
    const prefsRows = await db.notificationPreference.findMany({
      where: { userId: { in: recipients.map((row) => row.id) } },
      select: { userId: true, pushLevel: true, pushDepartment: true, quietHoursEnabled: true, quietHoursStart: true, quietHoursEnd: true, timeZone: true, showPreviews: true },
    });
    const prefsById = new Map(prefsRows.map((row) => [row.userId, row]));
    const url = counter.scope === "LEVEL" ? "/pulse?filter=level" : "/pulse?filter=department";
    let sentForScope = 0;
    for (const recipient of recipients) {
      const row = prefsById.get(recipient.id);
      const prefs = row
        ? { ...row, repliesMentions: true, newFollowers: true, messages: true, eventReminders: true, community: true, announcements: true, audiencePosts: true }
        : { ...(await getNotificationPreferences(db, recipient.id, recipient.university.timezone ?? "Africa/Lagos")) };
      if (counter.scope === "LEVEL" ? prefs.pushLevel !== true : prefs.pushDepartment !== true) continue;
      if (isQuietNow(prefs as never, now)) continue;
      const subscriptions = await db.pushSubscription.findMany({
        where: { userId: recipient.id, failureCount: { lt: 5 } },
        select: { id: true, endpoint: true, keysEncrypted: true },
        take: 5,
      });
      if (subscriptions.length === 0) continue;
      const tag = `konnekt-audience-${counter.scopeKey}`;
      const wire = buildPushPayload({
        kind: "AUDIENCE_POSTS",
        title:
          counter.scope === "LEVEL"
            ? `${counter.count} new ${counter.count === 1 ? "post" : "posts"} in your level`
            : "New posts in your department",
        targetType: "Audience",
        targetId: counter.scope === "LEVEL" ? `level:${counter.level}` : "department",
        targetUrl: url,
        showPreviews: false,
        tag,
      });
      const outcomes: PushOutcome[] = [];
      for (const subscription of subscriptions) {
        const outcome = await sendPushToSubscription(subscription, wire, { tag, urgency: "low" });
        outcomes.push(outcome);
        if (outcome === "sent") sentForScope += 1;
        if (outcome === "pruned") {
          await db.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
        }
      }
      await recordDelivery(db, universityId, outcomes);
    }
    if (sentForScope > 0) scopes += 1;
    pushes += sentForScope;
  }
  return { scopes, pushes };
}

/** Retention: personal rows live 30 days; delivered outbox rows and delivery
 *  counters are pruned in bounded batches so the free Neon storage holds. */
export async function purgeNotificationData(
  db: TenantClient,
  now = new Date(),
): Promise<{ notifications: number; outbox: number; deliveries: number }> {
  const notifications = await db.notification.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  const outbox = await db.notificationOutbox.deleteMany({
    where: { status: "DONE", processedAt: { lt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } },
  });
  const deliveries = await db.pushDelivery.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000) } },
  });
  const cutoffDay = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await db.pushBudget.deleteMany({ where: { day: { lt: cutoffDay } } });
  return { notifications: notifications.count, outbox: outbox.count, deliveries: deliveries.count };
}

/**
 * Quiet-hours digest. Notifications created during a recipient's quiet window
 * are held, then folded into one push after the window ends instead of a burst
 * of individual pushes. Messages, replies, moderation and critical items never
 * reach this queue because they ignore quiet hours.
 */
export async function sendQuietSummaries(
  universityId: string,
  options: { now?: Date; limit?: number } = {},
): Promise<{ summaries: number }> {
  if (!pushConfigured()) return { summaries: 0 };
  const db = tenantDb(universityId);
  const now = options.now ?? new Date();
  const candidates = await db.notification.findMany({
    where: {
      pushedAt: null,
      readAt: null,
      createdAt: { gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      category: { notIn: ["MESSAGES", "REPLIES_MENTIONS", "MODERATION_ACCOUNT"] },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, userId: true, createdAt: true },
    take: 1000,
  });
  if (candidates.length === 0) return { summaries: 0 };
  const byUser = new Map<string, string[]>();
  for (const row of candidates) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row.id]);
  let summaries = 0;
  for (const [userId, ids] of [...byUser.entries()].slice(0, options.limit ?? 100)) {
    const prefs = await getNotificationPreferences(db, userId);
    if (prefs.quietHoursEnabled && isQuietNow(prefs, now)) continue;
    const subscriptions = await db.pushSubscription.findMany({
      where: { userId, failureCount: { lt: 5 } },
      select: { id: true, endpoint: true, keysEncrypted: true },
      take: 5,
    });
    if (subscriptions.length === 0) continue;
    const tag = `konnekt-digest-${userId}`;
    const wire = buildPushPayload({
      kind: "AUDIENCE_POSTS",
      title: ids.length === 1 ? "You have a new notification" : `You have ${ids.length} new notifications`,
      targetType: "None",
      targetId: "digest",
      targetUrl: "/notifications",
      showPreviews: false,
      tag,
    });
    const outcomes: PushOutcome[] = [];
    for (const subscription of subscriptions) {
      const outcome = await sendPushToSubscription(subscription, wire, { tag, urgency: "low" });
      outcomes.push(outcome);
      if (outcome === "pruned") {
        await db.pushSubscription.delete({ where: { id: subscription.id } }).catch(() => undefined);
      }
    }
    await recordDelivery(db, universityId, outcomes);
    if (outcomes.includes("sent")) {
      summaries += 1;
      await db.notification.updateMany({ where: { id: { in: ids } }, data: { pushedAt: now } });
    }
  }
  return { summaries };
}
