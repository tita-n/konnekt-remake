/**
 * Pure messaging rules: who may start a conversation, what a member may do,
 * message windows and tombstones. No database or server imports.
 */

export const MESSAGE_MAX_LENGTH = 2_000;
export const GROUP_MAX_MEMBERS = 50;
export const GROUP_NAME_MAX = 80;
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const DELETE_FOR_ALL_WINDOW_MS = 60 * 60 * 1000;
export const MESSAGE_PAGE_SIZE = 30;
export const MESSAGE_SEARCH_WINDOW = 1_000;
export const MESSAGE_TOMBSTONE = "Message deleted";
export const MESSAGE_CONTEXT_AROUND_REPORT = 10;
/** Larger groups get a short per-sender pause; DMs and small groups do not. */
export const GROUP_SEND_COOLDOWN_MEMBERS = 10;
export const GROUP_SEND_COOLDOWN_MS = 2_000;

/** The fixed set of six reactions. Anything else is rejected server-side. */
export const MESSAGE_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;
export type MessageReactionEmoji = (typeof MESSAGE_REACTIONS)[number];

export function isAllowedReaction(value: string): value is MessageReactionEmoji {
  return (MESSAGE_REACTIONS as readonly string[]).includes(value);
}

import {
  canOpenConversation,
  canSendInConversation,
  canStartOrContinueConversation,
  groupAddOutcome as groupAddOutcomeRule,
  type ConversationType,
  type MemberState,
  type WhoCanMessage,
} from "./messaging-authorization";

export type { ConversationType, MemberState, WhoCanMessage } from "./messaging-authorization";
export { canOpenConversation, canSendInConversation } from "./messaging-authorization";

export const WHO_CAN_MESSAGE_LABELS: Record<WhoCanMessage, string> = {
  EVERYONE: "Everyone",
  FOLLOWING: "People I follow",
  NOBODY: "Nobody",
};

/**
 * The who-can-message decision table.
 *
 * - NOBODY: never.
 * - FOLLOWING: only someone the recipient follows, and only as a normal inbox
 *   message (they already have first contact).
 * - EVERYONE: someone the recipient follows goes straight to the inbox;
 *   everybody else starts a first-contact request.
 */
export type MessageAccess =
  | { allowed: true; delivery: "INBOX" | "REQUEST" }
  | { allowed: false; reason: "blocked" | "nobody" | "not_followed" | "inactive" };

export function canStartConversation(input: {
  whoCanMessage: WhoCanMessage;
  recipientFollowsSender: boolean;
  blockedEitherWay: boolean;
  recipientActive: boolean;
}): MessageAccess {
  const decision = canStartOrContinueConversation({
    senderId: "sender",
    recipientId: "recipient",
    senderStatus: "VERIFIED",
    recipientStatus: input.recipientActive ? "VERIFIED" : "SUSPENDED",
    recipientWhoCanMessage: input.whoCanMessage,
    recipientFollowsSender: input.recipientFollowsSender,
    senderFollowsRecipient: false,
    blockedEitherWay: input.blockedEitherWay,
  });
  if (!decision.allowed) {
    const reason =
      decision.reason === "blocked"
        ? "blocked"
        : decision.reason === "nobody"
          ? "nobody"
          : decision.reason === "not_followed"
            ? "not_followed"
            : "inactive";
    return { allowed: false, reason };
  }
  return { allowed: true, delivery: decision.delivery ?? "REQUEST" };
}

export type MemberRole = "OWNER" | "ADMIN" | "MEMBER";

/** Active membership is the only key that opens a conversation. */
export function canReadConversation(input: {
  memberState: MemberState | null;
  memberUniversityId: string | null;
  viewerUniversityId: string;
  conversationType?: ConversationType;
}): boolean {
  return Boolean(
    input.memberUniversityId === input.viewerUniversityId &&
      canOpenConversation({
        memberState: input.memberState,
        conversationType: input.conversationType ?? "GROUP",
      }),
  );
}

export function canSend(input: { memberState: MemberState | null; conversationType: ConversationType }): boolean {
  return canSendInConversation(input);
}

/**
 * Remaining cooldown for one sender in a group over ten active members. The
 * clock starts at their last non-system message, so creating a group does not
 * block the first real message.
 */
export function groupSendCooldownRemaining(input: {
  activeMembers: number;
  lastSentAt: Date | null;
  now?: Date;
}): number {
  if (input.activeMembers <= GROUP_SEND_COOLDOWN_MEMBERS || !input.lastSentAt) return 0;
  const elapsed = (input.now ?? new Date()).getTime() - input.lastSentAt.getTime();
  return Math.max(0, GROUP_SEND_COOLDOWN_MS - elapsed);
}

export type GroupAction =
  | "VIEW"
  | "SEND"
  | "ADD_MEMBER"
  | "REMOVE_MEMBER"
  | "SET_ADMIN"
  | "SET_NAME"
  | "SET_PHOTO"
  | "MUTE"
  | "ARCHIVE"
  | "PIN"
  | "LEAVE"
  | "TRANSFER_OWNER"
  | "DELETE_MESSAGE_FOR_ALL";

const GROUP_PERMISSIONS: Record<MemberRole, GroupAction[]> = {
  OWNER: [
    "VIEW",
    "SEND",
    "ADD_MEMBER",
    "REMOVE_MEMBER",
    "SET_ADMIN",
    "SET_NAME",
    "SET_PHOTO",
    "MUTE",
    "ARCHIVE",
    "PIN",
    "LEAVE",
    "TRANSFER_OWNER",
    "DELETE_MESSAGE_FOR_ALL",
  ],
  ADMIN: [
    "VIEW",
    "SEND",
    "ADD_MEMBER",
    "REMOVE_MEMBER",
    "SET_NAME",
    "SET_PHOTO",
    "MUTE",
    "ARCHIVE",
    "PIN",
    "LEAVE",
    "DELETE_MESSAGE_FOR_ALL",
  ],
  MEMBER: ["VIEW", "SEND", "MUTE", "ARCHIVE", "PIN", "LEAVE"],
};

export function canGroup(input: {
  role: MemberRole;
  state: MemberState;
  action: GroupAction;
}): boolean {
  if (input.state !== "ACTIVE") return false;
  return GROUP_PERMISSIONS[input.role].includes(input.action);
}

/**
 * A person can be added directly only when a follow exists in either
 * direction; otherwise they receive a group invite.
 */
export function groupAddOutcome(input: { followsEitherWay: boolean }): "ADD" | "INVITE" {
  return groupAddOutcomeRule(input);
}

/** Deterministic key for a DM pair, independent of who started it. */
export function dmKeyFor(userA: string, userB: string): string {
  return [userA, userB].sort().join(":");
}

export function canEditMessage(input: {
  senderId: string;
  viewerId: string;
  createdAt: Date;
  deletedForAll: boolean;
  now?: Date;
}): boolean {
  if (input.senderId !== input.viewerId) return false;
  if (input.deletedForAll) return false;
  return (input.now ?? new Date()).getTime() - input.createdAt.getTime() <= EDIT_WINDOW_MS;
}

export function canDeleteForEveryone(input: {
  senderId: string;
  viewerId: string;
  createdAt: Date;
  now?: Date;
}): boolean {
  if (input.senderId !== input.viewerId) return false;
  return (input.now ?? new Date()).getTime() - input.createdAt.getTime() <= DELETE_FOR_ALL_WINDOW_MS;
}

export function tombstoneBody(input: { deletedForAll: boolean; body: string | null }): string {
  return input.deletedForAll ? MESSAGE_TOMBSTONE : (input.body ?? "");
}

/** Validates one line of user text before it reaches the service. */
export function normalizeMessageBody(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.replace(/\r\n/g, "\n").trim();
  if (body.length === 0 || body.length > MESSAGE_MAX_LENGTH) return null;
  return body;
}

export function normalizeGroupName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > GROUP_NAME_MAX) return null;
  return name;
}

/**
 * Duplicate-message detection: the same text sent to five or more different
 * conversations within ten minutes is treated as spam. Counts distinct
 * conversations, not messages, so sending twice to one person is not spam.
 */
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
export const DUPLICATE_CONVERSATION_THRESHOLD = 5;

export function isDuplicateSpam(distinctConversationsWithSameBody: number): boolean {
  return distinctConversationsWithSameBody >= DUPLICATE_CONVERSATION_THRESHOLD;
}

/** Flag-only first-message content checks. Nothing is stored for this. */
export function firstMessageFlags(body: string): { phone: boolean; email: boolean; repeatedLinks: boolean } {
  const links = body.match(/https?:\/\/\S+/gi) ?? [];
  return {
    phone: /(?:\+?234|0)[789]\d{9}\b/.test(body.replace(/[^\d+]/g, "")),
    email: /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/.test(body),
    repeatedLinks: links.length >= 2,
  };
}
