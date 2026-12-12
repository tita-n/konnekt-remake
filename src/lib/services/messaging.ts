import "server-only";
import type { Prisma } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { tenantDb, withTenantTransaction, type TenantClient } from "@/lib/db/tenant";
import {
  canDeleteForEveryone,
  canEditMessage,
  canGroup,
  canOpenConversation,
  canSend,
  canStartConversation,
  dmKeyFor,
  firstMessageFlags,
  groupAddOutcome,
  groupSendCooldownRemaining,
  isAllowedReaction,
  isDuplicateSpam,
  MESSAGE_MAX_LENGTH,
  MESSAGE_PAGE_SIZE,
  MESSAGE_SEARCH_WINDOW,
  MESSAGE_TOMBSTONE,
  normalizeGroupName,
  normalizeMessageBody,
  type GroupAction,
  type MemberRole,
  type MemberState,
  type WhoCanMessage,
} from "@/lib/domain/messaging";
import { canStartOrContinueConversation } from "@/lib/domain/messaging-authorization";
import { SocialError } from "@/lib/posts/errors";
import { rateLimit } from "@/lib/security/rate-limit";
import type { MessageAccessView } from "@/lib/messaging/client-types";
import { enqueueNotification } from "@/lib/notifications/producers";
import { isHiddenAuthor, loadRelationships, type SocialViewer } from "./social";
import { assertWrite } from "./brakes";

const NOT_AVAILABLE = "This conversation isn't available.";

function notAvailable(): never {
  throw new SocialError(NOT_AVAILABLE, 404, "not_available");
}

const userCard = {
  id: true,
  username: true,
  fullName: true,
  photoUrl: true,
} satisfies Prisma.UserSelect;

type UserCard = Prisma.UserGetPayload<{ select: typeof userCard }>;

const messageSelect = {
  id: true,
  conversationId: true,
  seq: true,
  senderId: true,
  kind: true,
  body: true,
  mediaPublicId: true,
  replyToMessageId: true,
  clientMessageId: true,
  createdAt: true,
  editedAt: true,
  deletedAt: true,
  deletedForAll: true,
  sender: { select: userCard },
  replyTo: {
    select: {
      id: true,
      seq: true,
      senderId: true,
      kind: true,
      body: true,
      deletedForAll: true,
    },
  },
  reactions: { select: { emoji: true, userId: true } },
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof messageSelect }>;

export interface MessageView {
  id: string;
  conversationId: string;
  seq: number;
  sender: { id: string; username: string; fullName: string; photoUrl: string | null };
  kind: "TEXT" | "IMAGE" | "SYSTEM";
  body: string | null;
  mediaUrl: string | null;
  replyTo: {
    id: string;
    seq: number;
    senderId: string;
    kind: string;
    body: string | null;
  } | null;
  clientMessageId: string;
  createdAt: string;
  editedAt: string | null;
  deletedForAll: boolean;
  reactions: Array<{ emoji: string; count: number; mine: boolean }>;
}

function messageView(row: MessageRow, viewerId: string, hidden: boolean): MessageView {
  const body =
    row.deletedForAll || hidden
      ? row.deletedForAll
        ? MESSAGE_TOMBSTONE
        : null
      : row.body;
  const mediaUrl =
    !row.deletedForAll && !hidden && row.kind === "IMAGE" && row.mediaPublicId
      ? `/api/messages/${row.id}/media`
      : null;
  const grouped = new Map<string, number>();
  for (const reaction of row.reactions) {
    grouped.set(reaction.emoji, (grouped.get(reaction.emoji) ?? 0) + 1);
  }
  return {
    id: row.id,
    conversationId: row.conversationId,
    seq: row.seq,
    sender: {
      id: row.sender.id,
      username: row.sender.username,
      fullName: row.sender.fullName,
      photoUrl: row.sender.photoUrl,
    },
    kind: row.kind,
    body,
    mediaUrl,
    replyTo: row.replyTo
      ? {
          id: row.replyTo.id,
          seq: row.replyTo.seq,
          senderId: row.replyTo.senderId,
          kind: row.replyTo.kind,
          body: row.replyTo.deletedForAll ? MESSAGE_TOMBSTONE : row.replyTo.body,
        }
      : null,
    clientMessageId: row.clientMessageId,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedForAll: row.deletedForAll,
    reactions: [...grouped.entries()].map(([emoji, count]) => ({
      emoji,
      count,
      mine: row.reactions.some((reaction) => reaction.emoji === emoji && reaction.userId === viewerId),
    })),
  };
}

export interface MemberView {
  userId: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  role: MemberRole;
  state: MemberState;
  lastReadSeq: number;
}

export interface ConversationHeader {
  id: string;
  type: "DM" | "GROUP";
  name: string;
  photoUrl: string | null;
  members: MemberView[];
  lastSeq: number;
  lastMessageAt: string | null;
  viewer: {
    role: MemberRole;
    state: MemberState;
    lastReadSeq: number;
    mutedUntil: string | null;
    archivedAt: string | null;
    pinnedAt: string | null;
  };
  unread: number;
}

export interface ConversationSummary extends ConversationHeader {
  snippet: string;
  snippetKind: "TEXT" | "IMAGE" | "SYSTEM" | "NONE";
  snippetSenderId: string | null;
  canMessage: boolean;
}

/**
 * Resolve an ACTIVE membership. Every endpoint funnels through this so a
 * non-member, removed member, other tenant or nonexistent id all get the exact
 * same error object and status.
 */
async function requireMembership(
  db: TenantClient,
  viewer: SocialViewer,
  conversationId: string,
  options: { states?: MemberState[] } = {},
) {
  const member = await db.conversationMember.findFirst({
    where: {
      conversationId,
      userId: viewer.userId,
      ...(options.states ? { state: { in: options.states } } : { state: "ACTIVE" }),
    },
    select: {
      id: true,
      role: true,
      state: true,
      lastReadSeq: true,
      mutedUntil: true,
      archivedAt: true,
      pinnedAt: true,
      conversation: {
        select: {
          id: true,
          universityId: true,
          type: true,
          name: true,
          photoPublicId: true,
          lastSeq: true,
          lastMessageAt: true,
        },
      },
    },
  });
  if (!member || member.conversation.universityId !== viewer.universityId) notAvailable();
  if (member.conversation.type === "DM") {
    const other = await db.conversationMember.findFirst({
      where: { conversationId, userId: { not: viewer.userId } },
      select: { userId: true },
    });
    if (other) {
      const block = await db.block.findFirst({
        where: {
          OR: [
            { userId: viewer.userId, blockedUserId: other.userId },
            { userId: other.userId, blockedUserId: viewer.userId },
          ],
        },
        select: { id: true },
      });
      if (block) notAvailable();
    }
  }
  return member;
}

function memberView(row: {
  userId: string;
  role: string;
  state: string;
  lastReadSeq: number;
  user: UserCard;
}): MemberView {
  return {
    userId: row.userId,
    username: row.user.username,
    fullName: row.user.fullName,
    photoUrl: row.user.photoUrl,
    role: row.role as MemberRole,
    state: row.state as MemberState,
    lastReadSeq: row.lastReadSeq,
  };
}

/**
 * Read receipts are a DM feature. In a group only the viewer's own cursor is
 * returned; other members' read positions are never serialized.
 */
function visibleMemberView(
  row: {
    userId: string;
    role: string;
    state: string;
    lastReadSeq: number;
    user: UserCard;
  },
  viewerId: string,
  conversationType: string,
): MemberView {
  const view = memberView(row);
  if (conversationType === "GROUP" && view.userId !== viewerId) {
    return { ...view, lastReadSeq: 0 };
  }
  return view;
}

function displayName(
  conversation: { type: string; name: string | null },
  members: MemberView[],
  viewerId: string,
): string {
  if (conversation.type === "GROUP") return conversation.name ?? "Group chat";
  const other = members.find((member) => member.userId !== viewerId);
  // The counterpart is present even while a request is pending. Falling back
  // only when the account row is gone keeps a deleted account named honestly.
  return other?.fullName?.trim() || (other ? "Deleted account" : "Direct message");
}

async function headerFor(
  db: TenantClient,
  viewer: SocialViewer,
  conversationId: string,
): Promise<ConversationHeader> {
  const member = await requireMembership(db, viewer, conversationId, {
    states: ["ACTIVE", "REQUESTED"],
  });
  if (
    !canOpenConversation({
      memberState: member.state as MemberState,
      conversationType: member.conversation.type as "DM" | "GROUP",
    })
  ) {
    notAvailable();
  }
  const members = await db.conversationMember.findMany({
    where: {
      conversationId,
      // A direct-message request must still name its sender. A group only ever
      // lists active members; an invitee reads the invite preview instead.
      state:
        member.conversation.type === "DM"
          ? { in: ["ACTIVE", "REQUESTED", "INVITED", "DECLINED"] }
          : "ACTIVE",
    },
    orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
    select: { userId: true, role: true, state: true, lastReadSeq: true, user: { select: userCard } },
  });
  const mapped = members.map((row) => visibleMemberView(row, viewer.userId, member.conversation.type));
  return {
    id: member.conversation.id,
    type: member.conversation.type,
    name: displayName(member.conversation, mapped, viewer.userId),
    photoUrl: member.conversation.photoPublicId ? `/api/conversations/${member.conversation.id}/photo` : null,
    members: mapped,
    lastSeq: member.conversation.lastSeq,
    lastMessageAt: member.conversation.lastMessageAt?.toISOString() ?? null,
    viewer: {
      role: member.role as MemberRole,
      state: member.state as MemberState,
      lastReadSeq: member.lastReadSeq,
      mutedUntil: member.mutedUntil?.toISOString() ?? null,
      archivedAt: member.archivedAt?.toISOString() ?? null,
      pinnedAt: member.pinnedAt?.toISOString() ?? null,
    },
    unread: Math.max(0, member.conversation.lastSeq - member.lastReadSeq),
  };
}

/**
 * Claim the next per-conversation seq. updateMany + a same-transaction read
 * avoids the tenant client's single-row ownership lookup (which runs on the
 * unscoped client and cannot see a row created inside this transaction). The
 * row lock serializes concurrent senders, so seq values stay unique/ordered.
 */
async function nextSeq(tx: TenantClient, conversationId: string): Promise<number> {
  await tx.conversation.updateMany({
    where: { id: conversationId },
    data: { lastSeq: { increment: 1 }, lastMessageAt: new Date() },
  });
  const row = await tx.conversation.findFirst({
    where: { id: conversationId },
    select: { lastSeq: true },
  });
  if (!row) notAvailable();
  return row.lastSeq;
}

async function hiddenMessageIds(db: TenantClient, viewerId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.messageHide.findMany({
    where: { userId: viewerId, messageId: { in: ids } },
    select: { messageId: true },
  });
  return new Set(rows.map((row) => row.messageId));
}

function snippetFor(row: {
  kind: string;
  body: string | null;
  deletedForAll: boolean;
  senderId: string;
} | null): { snippet: string; snippetKind: ConversationSummary["snippetKind"]; snippetSenderId: string | null } {
  if (!row) return { snippet: "No messages yet", snippetKind: "NONE", snippetSenderId: null };
  if (row.deletedForAll) return { snippet: MESSAGE_TOMBSTONE, snippetKind: "TEXT", snippetSenderId: row.senderId };
  if (row.kind === "IMAGE") return { snippet: "Photo", snippetKind: "IMAGE", snippetSenderId: row.senderId };
  if (row.kind === "SYSTEM") return { snippet: row.body ?? "Group update", snippetKind: "SYSTEM", snippetSenderId: row.senderId };
  return {
    snippet: (row.body ?? "").replace(/\s+/g, " ").slice(0, 140),
    snippetKind: "TEXT",
    snippetSenderId: row.senderId,
  };
}

/** Chat and request inboxes share one loader and one round trip. */
export async function listConversations(
  viewer: SocialViewer,
  box: "chats" | "requests",
): Promise<ConversationSummary[]> {
  const db = tenantDb(viewer.universityId);
  const states: MemberState[] = box === "chats" ? ["ACTIVE"] : ["REQUESTED", "INVITED"];
  const [relationships, previewPreference] = await Promise.all([
    loadRelationships(db, viewer.userId),
    db.notificationPreference.findFirst({
      where: { userId: viewer.userId },
      select: { showPreviews: true },
    }),
  ]);
  // The inbox follows the same preview decision as notifications: an incoming
  // message body is shown only when the recipient opted in. Own messages and
  // system lines are always shown.
  const showPreviews = previewPreference?.showPreviews ?? false;
  const rows = await db.conversationMember.findMany({
    where: { userId: viewer.userId, state: { in: states } },
    orderBy: box === "chats" ? [{ pinnedAt: "desc" }, { conversation: { lastMessageAt: "desc" } }] : { updatedAt: "desc" },
    take: 50,
    relationLoadStrategy: "join",
    select: {
      role: true,
      state: true,
      lastReadSeq: true,
      mutedUntil: true,
      archivedAt: true,
      pinnedAt: true,
      conversation: {
        select: {
          id: true,
          type: true,
          name: true,
          photoPublicId: true,
          lastSeq: true,
          lastMessageAt: true,
          members: {
            // Direct messages always carry both real names, including while a
            // request is pending. Groups expose active members only.
            where: { state: { in: ["ACTIVE", "REQUESTED", "INVITED", "DECLINED"] } },
            select: { userId: true, role: true, state: true, lastReadSeq: true, user: { select: userCard } },
          },
          messages: {
            orderBy: { seq: "desc" },
            take: 1,
            select: { kind: true, body: true, deletedForAll: true, senderId: true, createdAt: true },
          },
        },
      },
    },
  });
  return rows
    .filter((row) => {
      if (row.conversation.type !== "DM") return true;
      const other = row.conversation.members.find((member) => member.userId !== viewer.userId);
      return !other || !isHiddenAuthor(relationships, other.userId, viewer.userId);
    })
    .map((row) => {
    const visibleMembers =
      row.conversation.type === "GROUP"
        ? row.conversation.members.filter((member) => member.state === "ACTIVE")
        : row.conversation.members;
    const members = visibleMembers.map((member) =>
      visibleMemberView(member, viewer.userId, row.conversation.type),
    );
    const last = row.conversation.messages[0] ?? null;
    const snippet =
      last && box === "chats" && !showPreviews && last.senderId !== viewer.userId && last.kind !== "SYSTEM"
        ? {
            snippet: last.kind === "IMAGE" ? "Photo" : "New message",
            snippetKind: (last.kind === "IMAGE" ? "IMAGE" : "TEXT") as ConversationSummary["snippetKind"],
            snippetSenderId: last.senderId,
          }
        : snippetFor(last);
    return {
      id: row.conversation.id,
      type: row.conversation.type,
      name: displayName(row.conversation, members, viewer.userId),
      photoUrl: row.conversation.photoPublicId ? `/api/conversations/${row.conversation.id}/photo` : null,
      members,
      lastSeq: row.conversation.lastSeq,
      lastMessageAt: row.conversation.lastMessageAt?.toISOString() ?? null,
      viewer: {
        role: row.role as MemberRole,
        state: row.state as MemberState,
        lastReadSeq: row.lastReadSeq,
        mutedUntil: row.mutedUntil?.toISOString() ?? null,
        archivedAt: row.archivedAt?.toISOString() ?? null,
        pinnedAt: row.pinnedAt?.toISOString() ?? null,
      },
      unread: Math.max(0, row.conversation.lastSeq - row.lastReadSeq),
      ...snippet,
      canMessage: row.state === "ACTIVE",
    };
  });
}

export interface ConversationPage {
  header: ConversationHeader;
  messages: MessageView[];
  nextCursor: number | null;
  hasMore: boolean;
}

/**
 * The decision a profile or people row uses to describe messaging. It mirrors
 * the same table `findOrCreateDm` enforces, so the UI can disable the control
 * with a reason instead of letting the student discover the rule by failure.
 */
export async function getMessageAccess(
  viewer: SocialViewer,
  targetId: string,
): Promise<MessageAccessView> {
  if (targetId === viewer.userId) {
    return { canMessage: false, delivery: null, reason: "self", label: "This is your profile" };
  }
  const db = tenantDb(viewer.universityId);
  const target = await db.user.findFirst({
    where: { id: targetId },
    select: { id: true, status: true, whoCanMessage: true, universityId: true },
  });
  if (!target || target.universityId !== viewer.universityId) {
    return { canMessage: false, delivery: null, reason: "inactive", label: "This student isn't available" };
  }
  const [block, follows] = await Promise.all([
    db.block.findFirst({
      where: {
        OR: [
          { userId: viewer.userId, blockedUserId: target.id },
          { userId: target.id, blockedUserId: viewer.userId },
        ],
      },
      select: { id: true },
    }),
    db.follow.findFirst({
      where: { followerId: target.id, followedId: viewer.userId },
      select: { id: true },
    }),
  ]);
  const access = canStartConversation({
    whoCanMessage: target.whoCanMessage as WhoCanMessage,
    recipientFollowsSender: Boolean(follows),
    blockedEitherWay: Boolean(block),
    recipientActive: target.status === "VERIFIED" || target.status === "ALUMNI",
  });
  if (!access.allowed) {
    const label =
      access.reason === "nobody"
        ? "Not accepting messages"
        : access.reason === "not_followed"
          ? "Only accepts messages from people they follow"
          : access.reason === "blocked"
            ? "Not available"
            : "This account can't receive messages";
    return { canMessage: false, delivery: null, reason: access.reason, label };
  }
  return {
    canMessage: true,
    delivery: access.delivery,
    reason: null,
    label: access.delivery === "REQUEST" ? "Send request" : "Message",
  };
}

export interface MessageSuggestion {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
}

export interface MessageSuggestions {
  recent: MessageSuggestion[];
  following: MessageSuggestion[];
}

/**
 * Starting points for the New message sheet: recent conversation partners and
 * the people this student follows. Both lists use the same block-filter as the
 * inbox, so a hidden account never appears here either.
 */
export async function listMessageSuggestions(viewer: SocialViewer): Promise<MessageSuggestions> {
  const db = tenantDb(viewer.universityId);
  const relationships = await loadRelationships(db, viewer.userId);
  const [memberships, follows] = await Promise.all([
    db.conversationMember.findMany({
      where: { userId: viewer.userId, state: "ACTIVE" },
      orderBy: { conversation: { lastMessageAt: "desc" } },
      take: 20,
      select: {
        conversation: {
          select: {
            members: {
              where: { state: "ACTIVE" },
              select: { user: { select: { ...userCard, department: { select: { name: true } } } } },
            },
          },
        },
      },
    }),
    db.follow.findMany({
      where: { followerId: viewer.userId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { followed: { select: { ...userCard, department: { select: { name: true } } } } },
    }),
  ]);
  const seen = new Set<string>();
  const recent: MessageSuggestion[] = [];
  for (const membership of memberships) {
    for (const member of membership.conversation.members) {
      const person = member.user;
      if (person.id === viewer.userId || seen.has(person.id)) continue;
      if (isHiddenAuthor(relationships, person.id, viewer.userId)) continue;
      seen.add(person.id);
      recent.push({ id: person.id, username: person.username, fullName: person.fullName, photoUrl: person.photoUrl });
      if (recent.length >= 8) break;
    }
    if (recent.length >= 8) break;
  }
  const following = follows
    .map((row) => row.followed)
    .filter((person) => !seen.has(person.id) && !isHiddenAuthor(relationships, person.id, viewer.userId))
    .slice(0, 8)
    .map((person) => ({ id: person.id, username: person.username, fullName: person.fullName, photoUrl: person.photoUrl }));
  return { recent, following };
}

/** Sum of unread sequences across active conversations, for the nav badge. */
export async function unreadInboxTotal(viewer: SocialViewer): Promise<number> {
  const db = tenantDb(viewer.universityId);
  const rows = await db.conversationMember.findMany({
    where: { userId: viewer.userId, state: "ACTIVE" },
    select: { lastReadSeq: true, conversation: { select: { lastSeq: true } } },
    take: 100,
  });
  return rows.reduce((total, row) => total + Math.max(0, row.conversation.lastSeq - row.lastReadSeq), 0);
}

/** Latest page of messages, newest last. Cursor is a seq, never an offset. */
export async function getConversationMessages(
  viewer: SocialViewer,
  conversationId: string,
  cursor?: number | null,
  afterSeq?: number | null,
): Promise<ConversationPage> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId, {
    states: ["ACTIVE", "REQUESTED"],
  });
  if (
    !canOpenConversation({
      memberState: member.state as MemberState,
      conversationType: member.conversation.type as "DM" | "GROUP",
    })
  ) {
    notAvailable();
  }
  const header = await headerFor(db, viewer, conversationId);
  const delta = typeof afterSeq === "number" && Number.isInteger(afterSeq) && afterSeq >= 0;
  const rows = await db.message.findMany({
    where: {
      conversationId,
      ...(delta ? { seq: { gt: afterSeq } } : cursor ? { seq: { lt: cursor } } : {}),
    },
    orderBy: { seq: delta ? "asc" : "desc" },
    take: MESSAGE_PAGE_SIZE + 1,
    relationLoadStrategy: "join",
    select: messageSelect,
  });
  const page = rows.slice(0, MESSAGE_PAGE_SIZE);
  const hidden = await hiddenMessageIds(db, viewer.userId, page.map((row) => row.id));
  const ordered = delta ? page : page.slice().reverse();
  return {
    header,
    messages: ordered.map((row) => messageView(row, viewer.userId, hidden.has(row.id))),
    nextCursor: delta
      ? null
      : rows.length > MESSAGE_PAGE_SIZE
        ? (page[page.length - 1]?.seq ?? null)
        : null,
    hasMore: delta ? false : rows.length > MESSAGE_PAGE_SIZE,
  };
}

async function limitMultiplier(db: TenantClient, viewer: SocialViewer): Promise<number> {
  const strikes = await db.strike.count({
    where: { userId: viewer.userId, expiresAt: { gt: new Date() } },
  });
  const base = viewer.contentLimitMultiplier ?? 1;
  return strikes > 0 ? base * 0.5 : base;
}

async function assertMessagingLimit(
  db: TenantClient,
  viewer: SocialViewer,
  name: "messageBurst" | "messageHourly" | "messageDaily" | "messageEdit" | "messageReaction" | "messageUpload" | "messageReport" | "newConversationDaily" | "newConversationYoung" | "groupCreate" | "groupMemberAction",
): Promise<void> {
  const multiplier = await limitMultiplier(db, viewer);
  const limit = await rateLimit(name, viewer.userId, { multiplier });
  if (!limit.success) {
    throw new SocialError("You've reached your messaging limit. Try again later.", 429, "rate_limited", limit.resetSeconds);
  }
}

/** Count declined requests and blocks against this sender in 24 hours. */
async function recentConversationRejections(db: TenantClient, userId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [declined, blocked] = await Promise.all([
    db.conversationMember.count({
      where: {
        state: "DECLINED",
        updatedAt: { gte: since },
        conversation: { type: "DM", members: { some: { userId } } },
      },
    }),
    db.block.count({ where: { blockedUserId: userId, createdAt: { gte: since } } }),
  ]);
  return declined + blocked;
}

async function assertNotRestricted(db: TenantClient, viewer: SocialViewer): Promise<void> {
  if ((await recentConversationRejections(db, viewer.userId)) >= 3) {
    throw new SocialError(
      "You can't start new conversations right now. This lifts after 24 hours.",
      429,
      "conversation_restricted",
    );
  }
}

/**
 * The one place a direct-message decision is made. It reads the current block,
 * follow and privacy state every time, including for an existing conversation,
 * and returns the recipient's existing membership so the service can repair a
 * stale REQUESTED/DECLINED row instead of reusing it blindly.
 */
async function authorizeDm(
  db: TenantClient,
  viewer: SocialViewer,
  target: {
    id: string;
    status: string;
    whoCanMessage: string;
    username: string;
  },
  conversationId?: string,
) {
  const [block, recipientFollows, senderFollows, existingMember] = await Promise.all([
    db.block.findFirst({
      where: {
        OR: [
          { userId: viewer.userId, blockedUserId: target.id },
          { userId: target.id, blockedUserId: viewer.userId },
        ],
      },
      select: { id: true },
    }),
    db.follow.findFirst({
      where: { followerId: target.id, followedId: viewer.userId },
      select: { id: true },
    }),
    db.follow.findFirst({
      where: { followerId: viewer.userId, followedId: target.id },
      select: { id: true },
    }),
    conversationId
      ? db.conversationMember.findFirst({
          where: { conversationId, userId: target.id },
          select: { id: true, state: true },
        })
      : Promise.resolve(null),
  ]);
  const decision = canStartOrContinueConversation({
    senderId: viewer.userId,
    recipientId: target.id,
    senderStatus: "VERIFIED",
    recipientStatus: target.status as "VERIFIED" | "ALUMNI" | "PENDING" | "REJECTED" | "SUSPENDED" | "DELETED" | "DEACTIVATED",
    recipientWhoCanMessage: target.whoCanMessage as WhoCanMessage,
    recipientFollowsSender: Boolean(recipientFollows),
    senderFollowsRecipient: Boolean(senderFollows),
    blockedEitherWay: Boolean(block),
    existingRecipientState: (existingMember?.state as MemberState | undefined) ?? null,
    existingConversation: Boolean(conversationId),
  });
  return { decision, existingMember };
}

function assertDmAllowed(decision: ReturnType<typeof canStartOrContinueConversation>): void {
  if (decision.allowed) return;
  if (decision.reason === "blocked" || decision.reason === "recipient_inactive" || decision.reason === "self") {
    throw new SocialError("That student isn't available.", 404);
  }
  throw new SocialError("This student isn't accepting messages right now.", 403, "messaging_closed");
}

async function findOrCreateDm(
  viewer: SocialViewer,
  targetUsername: string,
): Promise<{ id: string; created: boolean }> {
  const db = tenantDb(viewer.universityId);
  const target = await db.user.findFirst({
    where: { username: targetUsername.toLowerCase() },
    select: { id: true, status: true, whoCanMessage: true, universityId: true, username: true },
  });
  if (!target || target.id === viewer.userId) throw new SocialError("That student isn't available.", 404);

  const key = dmKeyFor(viewer.userId, target.id);
  const existing = await db.conversation.findFirst({
    where: { dmKey: key, type: "DM" },
    select: { id: true },
  });
  const { decision, existingMember } = await authorizeDm(db, viewer, target, existing?.id);
  assertDmAllowed(decision);

  if (existing) {
    // Re-evaluate an existing pair instead of trusting its old state. A policy
    // change (NOBODY/FOLLOWING), a declined request or a stale ACTIVE row must
    // not be a way around the setting.
    const nextState: MemberState =
      decision.outcome === "ACTIVE" ? "ACTIVE" : "REQUESTED";
    if (existingMember && existingMember.state !== nextState) {
      await db.conversationMember.update({
        where: { id: existingMember.id },
        data: {
          state: nextState,
          joinedAt: nextState === "ACTIVE" ? new Date() : undefined,
          contactApprovedAt: nextState === "ACTIVE" ? new Date() : null,
        },
      });
    }
    return { id: existing.id, created: false };
  }

  await assertNotRestricted(db, viewer);
  await assertMessagingLimit(db, viewer, viewer.accountAgeHours < 24 ? "newConversationYoung" : "newConversationDaily");

  try {
    const created = await withTenantTransaction(viewer.universityId, async (tx) => {
      const conversation = await tx.conversation.create({
        data: {
          universityId: viewer.universityId,
          type: "DM",
          createdById: viewer.userId,
          dmKey: key,
        },
        select: { id: true },
      });
      const approvedAt = new Date();
      await tx.conversationMember.createMany({
        data: [
          {
            universityId: viewer.universityId,
            conversationId: conversation.id,
            userId: viewer.userId,
            role: "MEMBER",
            state: "ACTIVE",
            contactApprovedAt: approvedAt,
          },
          {
            universityId: viewer.universityId,
            conversationId: conversation.id,
            userId: target.id,
            role: "MEMBER",
            state: decision.outcome === "ACTIVE" ? ("ACTIVE" as const) : ("REQUESTED" as const),
            contactApprovedAt: decision.outcome === "ACTIVE" ? approvedAt : null,
          },
        ],
        skipDuplicates: true,
      });
      return conversation.id;
    }, { maxWait: 10_000, timeout: 15_000 });
    return { id: created, created: true };
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      const raced = await db.conversation.findFirst({ where: { dmKey: key, type: "DM" }, select: { id: true } });
      if (raced) return { id: raced.id, created: false };
    }
    throw error;
  }
}

export async function startDirectConversation(
  viewer: SocialViewer,
  targetUsername: string,
): Promise<{ conversationId: string }> {
  const { id } = await findOrCreateDm(viewer, targetUsername);
  return { conversationId: id };
}

export async function createGroup(
  viewer: SocialViewer,
  input: { name: string; memberUsernames: string[]; photoPublicId?: string | null },
): Promise<{ conversationId: string }> {
  const name = normalizeGroupName(input.name);
  if (!name) throw new SocialError("Give the group a name of 2 to 80 characters.");
  const usernames = [...new Set(input.memberUsernames.map((item) => item.trim().toLowerCase()).filter(Boolean))];
  if (usernames.length === 0) throw new SocialError("Choose at least one person for the group.");
  if (usernames.length > 49) throw new SocialError("A group can have up to 50 members.");
  const db = tenantDb(viewer.universityId);
  await assertMessagingLimit(db, viewer, "groupCreate");
  const targets = await db.user.findMany({
    where: { username: { in: usernames }, status: { in: ["VERIFIED", "ALUMNI"] } },
    select: { id: true, username: true },
  });
  if (targets.length !== usernames.length) throw new SocialError("One of those students isn't available.", 404);
  const targetIds = targets.map((row) => row.id);
  const [blocks, viewerFollows, targetFollows] = await Promise.all([
    db.block.findMany({
      where: {
        OR: [
          { userId: viewer.userId, blockedUserId: { in: targetIds } },
          { userId: { in: targetIds }, blockedUserId: viewer.userId },
        ],
      },
      select: { userId: true, blockedUserId: true },
    }),
    db.follow.findMany({ where: { followerId: viewer.userId, followedId: { in: targetIds } }, select: { followedId: true } }),
    db.follow.findMany({ where: { followerId: { in: targetIds }, followedId: viewer.userId }, select: { followerId: true } }),
  ]);
  if (blocks.length > 0) throw new SocialError("One of those students can't be added to a group with you.");
  const followed = new Set([...viewerFollows.map((row) => row.followedId), ...targetFollows.map((row) => row.followerId)]);

  const conversationId = await withTenantTransaction(viewer.universityId, async (tx) => {
    const conversation = await tx.conversation.create({
      data: {
        universityId: viewer.universityId,
        type: "GROUP",
        name,
        photoPublicId: input.photoPublicId ?? null,
        createdById: viewer.userId,
        lastSeq: 1,
        lastMessageAt: new Date(),
      },
      select: { id: true },
    });
    await tx.conversationMember.createMany({
      data: [
        {
          universityId: viewer.universityId,
          conversationId: conversation.id,
          userId: viewer.userId,
          role: "OWNER",
          state: "ACTIVE",
          contactApprovedAt: new Date(),
        },
        ...targets.map((target) => ({
          universityId: viewer.universityId,
          conversationId: conversation.id,
          userId: target.id,
          role: "MEMBER" as const,
          state:
            groupAddOutcome({ followsEitherWay: followed.has(target.id) }) === "ADD"
              ? ("ACTIVE" as const)
              : ("INVITED" as const),
          contactApprovedAt:
            groupAddOutcome({ followsEitherWay: followed.has(target.id) }) === "ADD" ? new Date() : null,
          invitedById: viewer.userId,
        })),
      ],
    });
    await tx.message.create({
      data: {
        universityId: viewer.universityId,
        conversationId: conversation.id,
        seq: 1,
        senderId: viewer.userId,
        kind: "SYSTEM",
        body: `created the group "${name}"`,
        clientMessageId: `system:${conversation.id}:1`,
      },
    });
    await tx.conversationMember.updateMany({
      where: { conversationId: conversation.id, userId: viewer.userId },
      data: { lastReadSeq: 1 },
    });
    return conversation.id;
  }, { maxWait: 10_000, timeout: 15_000 });

  await writeAudit({
    actorId: viewer.userId,
    universityId: viewer.universityId,
    action: "messaging.group_created",
    targetType: "Conversation",
    targetId: conversationId,
    metadata: { memberCount: targets.length + 1 },
  }).catch(() => undefined);
  return { conversationId };
}

export interface SendInput {
  body?: string | null;
  kind?: "TEXT" | "IMAGE";
  mediaPublicId?: string | null;
  replyToMessageId?: string | null;
  clientMessageId: string;
}

/**
 * Send. The conversation row is the sequence arbiter: one atomic increment per
 * send inside the same transaction as the insert, so two senders can never get
 * the same seq and a retry with the same clientMessageId returns the original.
 */
export async function sendMessage(
  viewer: SocialViewer,
  conversationId: string,
  input: SendInput,
): Promise<MessageView> {
  await assertWrite("message", viewer.universityId);
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId);
  if (!canSend({ memberState: member.state as MemberState, conversationType: member.conversation.type })) {
    notAvailable();
  }
  const existing = await db.message.findFirst({
    where: { conversationId, senderId: viewer.userId, clientMessageId: input.clientMessageId },
    select: messageSelect,
  });
  if (existing) {
    // A replay returns the original row even if the pair has since closed; it
    // performs no new write and must stay idempotent under retries.
    const hidden = await hiddenMessageIds(db, viewer.userId, [existing.id]);
    return messageView(existing, viewer.userId, hidden.has(existing.id));
  }
  if (member.conversation.type === "DM") {
    const counterpart = await db.conversationMember.findFirst({
      where: { conversationId, userId: { not: viewer.userId } },
      select: { userId: true, user: { select: { status: true, whoCanMessage: true, username: true } } },
    });
    if (!counterpart) notAvailable();
    const { decision } = await authorizeDm(db, viewer, {
      id: counterpart.userId,
      status: counterpart.user.status,
      whoCanMessage: counterpart.user.whoCanMessage,
      username: counterpart.user.username,
    }, conversationId);
    // Mutual blocks are already a 404 in requireMembership; every other closed
    // setting is a refusal that reveals nothing about the conversation.
    if (!decision.allowed) {
      throw new SocialError("This student isn't accepting messages right now.", 403, "messaging_closed");
    }
  }

  const kind = input.kind ?? "TEXT";
  const body = kind === "TEXT" ? normalizeMessageBody(input.body) : null;
  if (kind === "TEXT" && !body) {
    throw new SocialError(`Write a message of 1 to ${MESSAGE_MAX_LENGTH.toLocaleString()} characters.`);
  }
  if (kind === "IMAGE" && !input.mediaPublicId?.startsWith("konnekt/messages/")) {
    throw new SocialError("Attach an image first.");
  }

  const otherMembers = await db.conversationMember.findMany({
    where: { conversationId, state: "ACTIVE", userId: { not: viewer.userId } },
    select: { userId: true },
  });
  // Requests and group invitations hear about the first contact too, but only
  // as a request line; their conversation stays unreadable until accepted.
  const pendingMembers = await db.conversationMember.findMany({
    where: { conversationId, state: { in: ["REQUESTED", "INVITED"] }, userId: { not: viewer.userId } },
    select: { userId: true },
  });
  if (member.conversation.type === "DM" && otherMembers.length === 1) {
    const blocked = await db.block.findFirst({
      where: {
        OR: [
          { userId: viewer.userId, blockedUserId: otherMembers[0]!.userId },
          { userId: otherMembers[0]!.userId, blockedUserId: viewer.userId },
        ],
      },
      select: { id: true },
    });
    if (blocked) notAvailable();
  }

  if (member.conversation.type === "GROUP") {
    const [activeMembers, lastSent] = await Promise.all([
      db.conversationMember.count({ where: { conversationId, state: "ACTIVE" } }),
      db.message.findFirst({
        where: { conversationId, senderId: viewer.userId, kind: { not: "SYSTEM" } },
        orderBy: { seq: "desc" },
        select: { createdAt: true },
      }),
    ]);
    const remaining = groupSendCooldownRemaining({
      activeMembers,
      lastSentAt: lastSent?.createdAt ?? null,
    });
    if (remaining > 0) {
      throw new SocialError(
        "Give the group a couple of seconds between messages.",
        429,
        "send_cooldown",
        Math.ceil(remaining / 1_000),
      );
    }
  }

  await assertMessagingLimit(db, viewer, "messageBurst");
  await assertMessagingLimit(db, viewer, "messageHourly");
  await assertMessagingLimit(db, viewer, "messageDaily");

  if (member.conversation.lastSeq === 0 && member.conversation.type === "DM") {
    await assertNotRestricted(db, viewer);
    await assertMessagingLimit(
      db,
      viewer,
      viewer.accountAgeHours < 24 ? "newConversationYoung" : "newConversationDaily",
    );
    if (body) {
      // Flag only. Nothing is stored for this check and the message still sends.
      void firstMessageFlags(body);
    }
  }

  if (body) {
    const duplicates = await db.message.findMany({
      where: {
        senderId: viewer.userId,
        body,
        deletedForAll: false,
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
        conversationId: { not: conversationId },
      },
      select: { conversationId: true },
      distinct: ["conversationId"],
      take: 6,
    });
    if (isDuplicateSpam(duplicates.length + 1)) {
      throw new SocialError(
        "That's the same message to a lot of people. Say it in your own words or start a group.",
        429,
        "duplicate_message",
      );
    }
  }

  if (input.replyToMessageId) {
    const reply = await db.message.findFirst({
      where: { id: input.replyToMessageId, conversationId },
      select: { id: true },
    });
    if (!reply) notAvailable();
  }

  const created = await withTenantTransaction(viewer.universityId, async (tx) => {
    const conversation = await nextSeq(tx, conversationId);
    const message = await tx.message.create({
      data: {
        universityId: viewer.universityId,
        conversationId,
        seq: conversation,
        senderId: viewer.userId,
        kind,
        body,
        mediaPublicId: kind === "IMAGE" ? input.mediaPublicId : null,
        replyToMessageId: input.replyToMessageId ?? null,
        clientMessageId: input.clientMessageId,
      },
      select: messageSelect,
    });
    await tx.conversationMember.update({
      where: { id: member.id },
      data: { lastReadSeq: conversation },
    });
    if (otherMembers.length > 0) {
      await enqueueNotification(tx, {
        universityId: viewer.universityId,
        kind: "MESSAGE",
        category: "MESSAGES",
        actorId: viewer.userId,
        actorName: viewer.fullName,
        dedupeKey: `message:${message.id}`,
        payload: {
          recipients: otherMembers.map((row) => row.userId),
          title: "sent you a message",
          targetType: "Conversation",
          targetId: conversationId,
          conversationId,
          messageId: message.id,
        },
      });
    }
    if (pendingMembers.length > 0) {
      await enqueueNotification(tx, {
        universityId: viewer.universityId,
        kind: "MESSAGE_REQUEST",
        category: "MESSAGES",
        actorId: viewer.userId,
        actorName: viewer.fullName,
        dedupeKey: `message-request:${message.id}`,
        payload: {
          recipients: pendingMembers.map((row) => row.userId),
          title: "sent you a message request",
          targetType: "Conversation",
          targetId: conversationId,
          conversationId,
          messageId: message.id,
        },
      });
    }
    return message;
  }, { maxWait: 10_000, timeout: 15_000 });

  return messageView(created, viewer.userId, false);
}

/** Throttled read tracking: at most one write per 5 seconds per conversation. */
const readWrites = new Map<string, number>();

export async function markRead(
  viewer: SocialViewer,
  conversationId: string,
  seq: number,
): Promise<{ lastReadSeq: number }> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId);
  const key = `${viewer.userId}:${conversationId}`;
  const next = Math.min(Math.max(0, Math.floor(seq)), member.conversation.lastSeq);
  const last = readWrites.get(key) ?? 0;
  if (Date.now() - last < 5_000) return { lastReadSeq: member.lastReadSeq };
  readWrites.set(key, Date.now());
  if (next > member.lastReadSeq) {
    await db.conversationMember.update({ where: { id: member.id }, data: { lastReadSeq: next } });
  }
  return { lastReadSeq: Math.max(next, member.lastReadSeq) };
}

export async function editMessage(
  viewer: SocialViewer,
  messageId: string,
  rawBody: unknown,
): Promise<MessageView> {
  const db = tenantDb(viewer.universityId);
  const message = await db.message.findFirst({
    where: { id: messageId },
    select: { ...messageSelect, conversationId: true },
  });
  if (!message) notAvailable();
  await requireMembership(db, viewer, message.conversationId);
  if (!canEditMessage({ senderId: message.senderId, viewerId: viewer.userId, createdAt: message.createdAt, deletedForAll: message.deletedForAll })) {
    throw new SocialError("You can only edit your own message within 15 minutes.");
  }
  const body = normalizeMessageBody(rawBody);
  if (!body) throw new SocialError(`Write a message of 1 to ${MESSAGE_MAX_LENGTH.toLocaleString()} characters.`);
  await assertMessagingLimit(db, viewer, "messageEdit");
  const updated = await db.message.update({
    where: { id: messageId },
    data: { body, editedAt: new Date() },
    select: messageSelect,
  });
  return messageView(updated, viewer.userId, false);
}

export async function deleteMessage(
  viewer: SocialViewer,
  messageId: string,
  scope: "me" | "all",
): Promise<{ ok: true }> {
  const db = tenantDb(viewer.universityId);
  const message = await db.message.findFirst({
    where: { id: messageId },
    select: { id: true, conversationId: true, senderId: true, createdAt: true },
  });
  if (!message) notAvailable();
  const member = await requireMembership(db, viewer, message.conversationId);
  if (scope === "me") {
    await db.messageHide.createMany({
      data: [{ universityId: viewer.universityId, messageId, userId: viewer.userId }],
      skipDuplicates: true,
    });
    return { ok: true };
  }
  const isSender = canDeleteForEveryone({
    senderId: message.senderId,
    viewerId: viewer.userId,
    createdAt: message.createdAt,
  });
  const isGroupModerator =
    member.conversation.type === "GROUP" &&
    canGroup({ role: member.role as MemberRole, state: member.state as MemberState, action: "DELETE_MESSAGE_FOR_ALL" });
  if (!isSender && !isGroupModerator) {
    throw new SocialError("You can only delete this for everyone within an hour.");
  }
  await db.message.update({
    where: { id: messageId },
    data: { deletedForAll: true, deletedAt: new Date(), body: null, mediaPublicId: null },
  });
  return { ok: true };
}

export async function toggleReaction(
  viewer: SocialViewer,
  messageId: string,
  emoji: string,
): Promise<{ reacted: boolean }> {
  if (!isAllowedReaction(emoji)) throw new SocialError("Choose one of the message reactions.");
  const db = tenantDb(viewer.universityId);
  const message = await db.message.findFirst({
    where: { id: messageId },
    select: { id: true, conversationId: true, deletedForAll: true },
  });
  if (!message) notAvailable();
  await requireMembership(db, viewer, message.conversationId);
  if (message.deletedForAll) throw new SocialError("That message was deleted.");
  await assertMessagingLimit(db, viewer, "messageReaction");
  const existing = await db.messageReaction.findFirst({
    where: { messageId, userId: viewer.userId },
    select: { id: true, emoji: true },
  });
  if (existing) {
    await db.messageReaction.delete({ where: { id: existing.id } });
    if (existing.emoji !== emoji) {
      await db.messageReaction.create({
        data: { universityId: viewer.universityId, messageId, userId: viewer.userId, emoji },
      });
      return { reacted: true };
    }
    return { reacted: false };
  }
  await db.messageReaction.create({
    data: { universityId: viewer.universityId, messageId, userId: viewer.userId, emoji },
  });
  return { reacted: true };
}

/** Message search is limited to this conversation's last 1,000 messages. */
export async function searchConversationMessages(
  viewer: SocialViewer,
  conversationId: string,
  query: string,
): Promise<MessageView[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId);
  const floor = Math.max(1, member.conversation.lastSeq - MESSAGE_SEARCH_WINDOW);
  const rows = await db.message.findMany({
    where: {
      conversationId,
      seq: { gte: floor },
      deletedForAll: false,
      kind: "TEXT",
      body: { contains: q, mode: "insensitive" },
    },
    orderBy: { seq: "desc" },
    take: 30,
    select: messageSelect,
  });
  const hidden = await hiddenMessageIds(db, viewer.userId, rows.map((row) => row.id));
  return rows.filter((row) => !hidden.has(row.id)).map((row) => messageView(row, viewer.userId, false));
}

/* ------------------------------- reports ------------------------------- */

export async function reportMessages(
  viewer: SocialViewer,
  conversationId: string,
  messageIds: string[],
  reason: string,
  details?: string,
): Promise<{ id: string }> {
  const { REPORT_REASONS } = await import("@/lib/domain/moderation");
  const db = tenantDb(viewer.universityId);
  await requireMembership(db, viewer, conversationId);
  await assertMessagingLimit(db, viewer, "messageReport");
  if (!REPORT_REASONS.includes(reason as never)) throw new SocialError("Choose a reason for the report.");
  const ids = [...new Set(messageIds.filter((id) => typeof id === "string"))];
  if (ids.length === 0) throw new SocialError("Choose at least one message to report.");
  const messages = await db.message.findMany({
    where: { id: { in: ids }, conversationId, deletedForAll: false },
    select: { id: true, senderId: true },
  });
  if (messages.length !== ids.length) notAvailable();
  if (messages.every((message) => message.senderId === viewer.userId)) {
    throw new SocialError("You can't report your own messages.");
  }
  const report = await db.messageReport.create({
    data: {
      universityId: viewer.universityId,
      reporterId: viewer.userId,
      conversationId,
      messageIds: ids,
      reason: reason as never,
      details: typeof details === "string" ? details.trim().slice(0, 500) || null : null,
    },
    select: { id: true },
  });
  await writeAudit({
    actorId: viewer.userId,
    universityId: viewer.universityId,
    action: "messaging.report_created",
    targetType: "MessageReport",
    targetId: report.id,
    metadata: { messageCount: ids.length, reason },
  }).catch(() => undefined);
  return report;
}

/* ------------------------------ requests ------------------------------ */

export async function acceptRequest(viewer: SocialViewer, conversationId: string): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId, { states: ["REQUESTED"] });
  await db.conversationMember.update({
    where: { id: member.id },
    data: { state: "ACTIVE", joinedAt: new Date(), contactApprovedAt: new Date() },
  });
  await writeAudit({
    actorId: viewer.userId,
    universityId: viewer.universityId,
    action: "messaging.request_accepted",
    targetType: "Conversation",
    targetId: conversationId,
    metadata: {},
  }).catch(() => undefined);
}

export async function declineRequest(viewer: SocialViewer, conversationId: string): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId, { states: ["REQUESTED", "INVITED"] });
  await db.conversationMember.update({
    where: { id: member.id },
    data: { state: "DECLINED" },
  });
}

/** Accepting an invite is the same state transition as a message request. */
export async function acceptGroupInvite(viewer: SocialViewer, conversationId: string): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId, { states: ["INVITED"] });
  const count = await db.conversationMember.count({
    where: { conversationId, state: "ACTIVE" },
  });
  if (count >= 50) throw new SocialError("That group is full.");
  await db.conversationMember.update({
    where: { id: member.id },
    data: { state: "ACTIVE", joinedAt: new Date(), contactApprovedAt: new Date() },
  });
}

/* -------------------------------- groups -------------------------------- */

async function requireGroupPermission(
  db: TenantClient,
  viewer: SocialViewer,
  conversationId: string,
  action: GroupAction,
) {
  const member = await requireMembership(db, viewer, conversationId);
  if (member.conversation.type !== "GROUP") notAvailable();
  if (!canGroup({ role: member.role as MemberRole, state: member.state as MemberState, action })) {
    throw new SocialError("You don't have permission to do that in this group.", 403);
  }
  return member;
}

export async function updateGroup(
  viewer: SocialViewer,
  conversationId: string,
  input: { name?: string; photoPublicId?: string | null },
): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId);
  if (member.conversation.type !== "GROUP") notAvailable();
  if (input.name !== undefined) {
    await requireGroupPermission(db, viewer, conversationId, "SET_NAME");
    const name = normalizeGroupName(input.name);
    if (!name) throw new SocialError("Give the group a name of 2 to 80 characters.");
    await withTenantTransaction(viewer.universityId, async (tx) => {
      await tx.conversation.update({ where: { id: conversationId }, data: { name } });
      const seq = await nextSeq(tx, conversationId);
      await tx.message.create({
        data: {
          universityId: viewer.universityId,
          conversationId,
          seq,
          senderId: viewer.userId,
          kind: "SYSTEM",
          body: `renamed the group to "${name}"`,
          clientMessageId: `system:${conversationId}:${seq}`,
        },
      });
    });
  }
  if (input.photoPublicId !== undefined) {
    await requireGroupPermission(db, viewer, conversationId, "SET_PHOTO");
    await db.conversation.update({
      where: { id: conversationId },
      data: { photoPublicId: input.photoPublicId },
    });
  }
}

export async function addGroupMembers(
  viewer: SocialViewer,
  conversationId: string,
  usernames: string[],
): Promise<{ added: number; invited: number }> {
  const db = tenantDb(viewer.universityId);
  await requireGroupPermission(db, viewer, conversationId, "ADD_MEMBER");
  await assertMessagingLimit(db, viewer, "groupMemberAction");
  const unique = [...new Set(usernames.map((item) => item.trim().toLowerCase()).filter(Boolean))];
  if (unique.length === 0) throw new SocialError("Choose at least one person.");
  const targets = await db.user.findMany({
    where: { username: { in: unique }, status: { in: ["VERIFIED", "ALUMNI"] } },
    select: { id: true },
  });
  if (targets.length !== unique.length) throw new SocialError("One of those students isn't available.", 404);
  const targetIds = targets.map((row) => row.id);
  const [activeCount, existing, blocks, viewerFollows, targetFollows] = await Promise.all([
    db.conversationMember.count({ where: { conversationId, state: "ACTIVE" } }),
    db.conversationMember.findMany({ where: { conversationId, userId: { in: targetIds } }, select: { userId: true } }),
    db.block.findMany({
      where: {
        OR: [
          { userId: viewer.userId, blockedUserId: { in: targetIds } },
          { userId: { in: targetIds }, blockedUserId: viewer.userId },
        ],
      },
      select: { id: true },
    }),
    db.follow.findMany({ where: { followerId: viewer.userId, followedId: { in: targetIds } }, select: { followedId: true } }),
    db.follow.findMany({ where: { followerId: { in: targetIds }, followedId: viewer.userId }, select: { followerId: true } }),
  ]);
  if (existing.length > 0) throw new SocialError("One of those students is already in the group.");
  if (activeCount + targetIds.length > 50) throw new SocialError("A group can have up to 50 members.");
  if (blocks.length > 0) throw new SocialError("One of those students can't be added to a group with you.");
  const followed = new Set([...viewerFollows.map((row) => row.followedId), ...targetFollows.map((row) => row.followerId)]);
  let added = 0;
  let invited = 0;
  await withTenantTransaction(viewer.universityId, async (tx) => {
    for (const target of targetIds) {
      const outcome = groupAddOutcome({ followsEitherWay: followed.has(target) });
      await tx.conversationMember.create({
        data: {
          universityId: viewer.universityId,
          conversationId,
          userId: target,
          role: "MEMBER",
          state: outcome === "ADD" ? "ACTIVE" : "INVITED",
          contactApprovedAt: outcome === "ADD" ? new Date() : null,
          invitedById: viewer.userId,
        },
      });
      if (outcome === "ADD") added += 1;
      else invited += 1;
    }
  });
  return { added, invited };
}

export async function removeGroupMember(
  viewer: SocialViewer,
  conversationId: string,
  targetUserId: string,
): Promise<void> {
  const db = tenantDb(viewer.universityId);
  await requireGroupPermission(db, viewer, conversationId, "REMOVE_MEMBER");
  const target = await db.conversationMember.findFirst({
    where: { conversationId, userId: targetUserId },
    select: { id: true, role: true, state: true },
  });
  if (!target) notAvailable();
  if (target.role === "OWNER") throw new SocialError("Transfer ownership before removing the owner.");
  await db.conversationMember.update({ where: { id: target.id }, data: { state: "REMOVED" } });
}

export async function leaveGroup(viewer: SocialViewer, conversationId: string): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireGroupPermission(db, viewer, conversationId, "LEAVE");
  if (member.role === "OWNER") {
    const owners = await db.conversationMember.count({ where: { conversationId, role: "OWNER", state: "ACTIVE" } });
    if (owners <= 1) throw new SocialError("Transfer ownership to someone else before you leave.");
  }
  await db.conversationMember.update({ where: { id: member.id }, data: { state: "LEFT" } });
}

export async function transferOwnership(
  viewer: SocialViewer,
  conversationId: string,
  targetUserId: string,
): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireGroupPermission(db, viewer, conversationId, "TRANSFER_OWNER");
  if (targetUserId === viewer.userId) return;
  const target = await db.conversationMember.findFirst({
    where: { conversationId, userId: targetUserId, state: "ACTIVE" },
    select: { id: true },
  });
  if (!target) notAvailable();
  await withTenantTransaction(viewer.universityId, async (tx) => {
    await tx.conversationMember.update({ where: { id: target.id }, data: { role: "OWNER" } });
    await tx.conversationMember.update({ where: { id: member.id }, data: { role: "ADMIN" } });
  });
}

export async function setGroupAdmin(
  viewer: SocialViewer,
  conversationId: string,
  targetUserId: string,
  admin: boolean,
): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireGroupPermission(db, viewer, conversationId, "SET_ADMIN");
  const target = await db.conversationMember.findFirst({
    where: { conversationId, userId: targetUserId, state: "ACTIVE" },
    select: { id: true, role: true },
  });
  if (!target) notAvailable();
  if (target.role === "OWNER") throw new SocialError("The owner already has every permission.");
  await db.conversationMember.update({
    where: { id: target.id },
    data: { role: admin ? "ADMIN" : "MEMBER" },
  });
}

/** Mute/archive/pin are private to one member and never affect delivery. */
export async function setConversationFlag(
  viewer: SocialViewer,
  conversationId: string,
  input: { mutedUntil?: Date | null; archived?: boolean; pinned?: boolean },
): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId);
  await db.conversationMember.update({
    where: { id: member.id },
    data: {
      ...(input.mutedUntil !== undefined ? { mutedUntil: input.mutedUntil } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date() : null } : {}),
      ...(input.pinned !== undefined ? { pinnedAt: input.pinned ? new Date() : null } : {}),
    },
  });
}

/** Media access re-checks membership first; the caller then signs a short URL. */
export async function getMessageMedia(
  viewer: SocialViewer,
  messageId: string,
): Promise<{ publicId: string; kind: string }> {
  const db = tenantDb(viewer.universityId);
  const message = await db.message.findFirst({
    where: { id: messageId },
    select: { conversationId: true, kind: true, mediaPublicId: true, deletedForAll: true },
  });
  if (!message) notAvailable();
  await requireMembership(db, viewer, message.conversationId);
  if (message.deletedForAll || message.kind !== "IMAGE" || !message.mediaPublicId) notAvailable();
  return { publicId: message.mediaPublicId, kind: message.kind };
}

export async function setGroupPhoto(
  viewer: SocialViewer,
  conversationId: string,
  photoPublicId: string,
): Promise<void> {
  const db = tenantDb(viewer.universityId);
  await requireGroupPermission(db, viewer, conversationId, "SET_PHOTO");
  await db.conversation.update({ where: { id: conversationId }, data: { photoPublicId } });
}

export async function getConversationPhoto(
  viewer: SocialViewer,
  conversationId: string,
): Promise<{ publicId: string }> {
  const db = tenantDb(viewer.universityId);
  await requireMembership(db, viewer, conversationId, { states: ["ACTIVE", "REQUESTED", "INVITED"] });
  const conversation = await db.conversation.findFirst({
    where: { id: conversationId },
    select: { photoPublicId: true },
  });
  if (!conversation?.photoPublicId) notAvailable();
  return { publicId: conversation.photoPublicId };
}

export async function getGroupMembers(
  viewer: SocialViewer,
  conversationId: string,
): Promise<MemberView[]> {
  const db = tenantDb(viewer.universityId);
  await requireMembership(db, viewer, conversationId);
  const rows = await db.conversationMember.findMany({
    where: { conversationId, state: { in: ["ACTIVE", "INVITED"] } },
    orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
    select: { userId: true, role: true, state: true, lastReadSeq: true, user: { select: userCard } },
  });
  return rows.map(memberView);
}

/**
 * Recipients for a pointer-only realtime event, plus the sequence it refers
 * to. Reads the same membership check as every other endpoint, so a removed
 * member or a blocked pair cannot be notified about a conversation.
 */
export async function pointerRecipients(
  viewer: SocialViewer,
  conversationId: string,
): Promise<{ seq: number; recipientIds: string[] }> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId, {
    states: ["ACTIVE", "REQUESTED", "INVITED"],
  });
  const rows = await db.conversationMember.findMany({
    where: { conversationId, state: "ACTIVE", userId: { not: viewer.userId } },
    select: { userId: true },
  });
  return { seq: member.conversation.lastSeq, recipientIds: rows.map((row) => row.userId) };
}

/** Blocking from a request also declines it and is symmetric. */
export async function blockRequestSender(viewer: SocialViewer, conversationId: string): Promise<void> {
  const db = tenantDb(viewer.universityId);
  const member = await requireMembership(db, viewer, conversationId, { states: ["REQUESTED", "INVITED"] });
  const other = await db.conversationMember.findFirst({
    where: { conversationId, userId: { not: viewer.userId }, state: "ACTIVE" },
    select: { user: { select: { username: true } } },
  });
  await db.conversationMember.update({ where: { id: member.id }, data: { state: "DECLINED" } });
  if (other?.user.username) {
    const { toggleBlock } = await import("./moderation");
    await toggleBlock(viewer, other.user.username);
  }
}
