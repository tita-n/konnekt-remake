import type { NotificationCategory, NotificationKind } from "@prisma/client";

/**
 * Pure notification rules. No database, no request context: the dispatcher,
 * the settings screen and the unit tests all read the same table, so a category
 * cannot be toggleable in the UI and mandatory in the sender.
 */

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  REPLIES_MENTIONS: "Replies and mentions",
  NEW_FOLLOWERS: "New followers",
  MESSAGES: "Messages",
  EVENT_REMINDERS: "Event reminders and updates",
  COMMUNITY: "Communities",
  ANNOUNCEMENTS: "Official announcements",
  MODERATION_ACCOUNT: "Moderation and account",
  AUDIENCE_POSTS: "Audience posts",
};

export const CATEGORY_DESCRIPTIONS: Record<NotificationCategory, string> = {
  REPLIES_MENTIONS: "When someone replies to your post or mentions you.",
  NEW_FOLLOWERS: "When another student follows you.",
  MESSAGES: "New direct messages and message requests. Never the message text unless previews are on.",
  EVENT_REMINDERS: "Reminders for events you are going to or interested in, plus changes and cancellations.",
  COMMUNITY: "Join request decisions, invites, role changes and removals.",
  ANNOUNCEMENTS: "Official notices from your university. Critical ones always arrive.",
  MODERATION_ACCOUNT: "Warnings, removals, suspensions and verification decisions. Always delivered.",
  AUDIENCE_POSTS: "New posts in your level and department, grouped into one item.",
};

/** Moderation/account cannot be switched off. Critical announcements are
 *  handled per item, not by removing the whole category. */
export const MANDATORY_CATEGORIES: ReadonlySet<NotificationCategory> = new Set(["MODERATION_ACCOUNT"]);

export const CATEGORY_ORDER: NotificationCategory[] = [
  "REPLIES_MENTIONS",
  "NEW_FOLLOWERS",
  "MESSAGES",
  "EVENT_REMINDERS",
  "COMMUNITY",
  "ANNOUNCEMENTS",
  "AUDIENCE_POSTS",
  "MODERATION_ACCOUNT",
];

export const KIND_CATEGORY: Record<NotificationKind, NotificationCategory> = {
  MENTION: "REPLIES_MENTIONS",
  REPLY: "REPLIES_MENTIONS",
  FOLLOW: "NEW_FOLLOWERS",
  MESSAGE: "MESSAGES",
  MESSAGE_REQUEST: "MESSAGES",
  EVENT_REMINDER_HOUR: "EVENT_REMINDERS",
  EVENT_REMINDER_START: "EVENT_REMINDERS",
  EVENT_UPDATE: "EVENT_REMINDERS",
  EVENT_CANCELLED: "EVENT_REMINDERS",
  EVENT_WAITLIST_PROMOTED: "EVENT_REMINDERS",
  COMMUNITY_JOIN_APPROVED: "COMMUNITY",
  COMMUNITY_JOIN_DECLINED: "COMMUNITY",
  COMMUNITY_INVITE: "COMMUNITY",
  COMMUNITY_ROLE: "COMMUNITY",
  COMMUNITY_REMOVED: "COMMUNITY",
  ANNOUNCEMENT: "ANNOUNCEMENTS",
  MODERATION_WARNING: "MODERATION_ACCOUNT",
  MODERATION_CONTENT_REMOVED: "MODERATION_ACCOUNT",
  MODERATION_SUSPENSION: "MODERATION_ACCOUNT",
  MODERATION_REINSTATED: "MODERATION_ACCOUNT",
  VERIFICATION_DECISION: "MODERATION_ACCOUNT",
  AUDIENCE_POSTS: "AUDIENCE_POSTS",
};

/** Categories that ignore quiet hours. Critical announcement pushes do too,
 *  but that is decided per item from the `critical` flag. */
const QUIET_HOURS_EXEMPT_CATEGORIES: ReadonlySet<NotificationCategory> = new Set([
  "MODERATION_ACCOUNT",
  "REPLIES_MENTIONS",
  "MESSAGES",
]);

export function quietHoursExempt(kind: NotificationKind, critical = false): boolean {
  if (critical) return true;
  return QUIET_HOURS_EXEMPT_CATEGORIES.has(KIND_CATEGORY[kind]);
}

/** Critical and security/moderation pushes never count against a daily cap. */
export function isCriticalKind(kind: NotificationKind): boolean {
  return kind === "MODERATION_SUSPENSION" || kind === "MODERATION_CONTENT_REMOVED" || kind === "ANNOUNCEMENT";
}

export type PushLane = "standard" | "direct" | "critical";

export function pushLane(kind: NotificationKind, critical = false): PushLane {
  if (critical || kind === "MODERATION_SUSPENSION" || kind === "MODERATION_CONTENT_REMOVED") return "critical";
  if (kind === "MESSAGE" || kind === "MESSAGE_REQUEST") return "direct";
  return "standard";
}

export const DAILY_PUSH_CAPS: Record<Exclude<PushLane, "critical">, number> = {
  standard: 8,
  direct: 30,
};

/** At most one aggregate push per scope in this window. */
export const AGGREGATE_PUSH_WINDOW_MS = 30 * 60 * 1000;

/** The mention-notification cap per post. */
export const MENTION_RECIPIENT_CAP = 10;

export const NOTIFICATION_RETENTION_DAYS = 30;
export const UNREAD_CAP = 200;

export interface PreferenceShape {
  repliesMentions: boolean;
  newFollowers: boolean;
  messages: boolean;
  eventReminders: boolean;
  community: boolean;
  announcements: boolean;
  audiencePosts: boolean;
  pushLevel: boolean;
  pushDepartment: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: number;
  quietHoursEnd: number;
  timeZone: string;
  showPreviews: boolean;
}

export const DEFAULT_PREFERENCES: PreferenceShape = {
  repliesMentions: true,
  newFollowers: true,
  messages: true,
  eventReminders: true,
  community: true,
  announcements: true,
  audiencePosts: true,
  pushLevel: false,
  pushDepartment: false,
  quietHoursEnabled: false,
  quietHoursStart: 22 * 60,
  quietHoursEnd: 7 * 60,
  timeZone: "Africa/Lagos",
  showPreviews: false,
};

const CATEGORY_FLAG: Record<Exclude<NotificationCategory, "MODERATION_ACCOUNT">, keyof PreferenceShape> = {
  REPLIES_MENTIONS: "repliesMentions",
  NEW_FOLLOWERS: "newFollowers",
  MESSAGES: "messages",
  EVENT_REMINDERS: "eventReminders",
  COMMUNITY: "community",
  ANNOUNCEMENTS: "announcements",
  AUDIENCE_POSTS: "audiencePosts",
};

/** In-app delivery: mandatory categories always pass. */
export function categoryAllowsInApp(prefs: PreferenceShape, category: NotificationCategory, critical = false): boolean {
  if (critical) return true;
  if (MANDATORY_CATEGORIES.has(category)) return true;
  const flag = CATEGORY_FLAG[category as Exclude<NotificationCategory, "MODERATION_ACCOUNT">];
  if (!flag) return true;
  return prefs[flag] !== false;
}

/** Push delivery is in-app delivery plus the push-specific switches. */
export function categoryAllowsPush(
  prefs: PreferenceShape,
  category: NotificationCategory,
  critical = false,
): boolean {
  if (!categoryAllowsInApp(prefs, category, critical)) return false;
  if (critical || MANDATORY_CATEGORIES.has(category)) return true;
  // Audience posts are in-app only by default and opt in per scope.
  if (category === "AUDIENCE_POSTS") return prefs.pushLevel || prefs.pushDepartment;
  return true;
}

export function audienceScopePushEnabled(prefs: PreferenceShape, scope: "LEVEL" | "DEPARTMENT"): boolean {
  return scope === "LEVEL" ? prefs.pushLevel : prefs.pushDepartment;
}

/** Minutes after local midnight in the given IANA zone. */
export function localMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

/** Handles windows that cross midnight (22:00–07:00). */
export function insideQuietHours(minutes: number, start: number, end: number): boolean {
  const safeStart = ((start % 1440) + 1440) % 1440;
  const safeEnd = ((end % 1440) + 1440) % 1440;
  if (safeStart === safeEnd) return false;
  if (safeStart < safeEnd) return minutes >= safeStart && minutes < safeEnd;
  return minutes >= safeStart || minutes < safeEnd;
}

export function isQuietNow(prefs: PreferenceShape, now: Date): boolean {
  if (!prefs.quietHoursEnabled) return false;
  return insideQuietHours(localMinutes(now, prefs.timeZone), prefs.quietHoursStart, prefs.quietHoursEnd);
}

/** Collapse tag: a newer push replaces an older one for the same thing. */
export function collapseTag(input: {
  kind: NotificationKind;
  targetType: string;
  targetId: string;
  conversationId?: string | null;
  eventId?: string | null;
}): string {
  if (input.conversationId) return `konnekt-conversation-${input.conversationId}`;
  if (input.eventId) return `konnekt-event-${input.eventId}`;
  return `konnekt-${input.targetType}-${input.targetId}`;
}

export interface PushPayloadInput {
  kind: NotificationKind;
  title: string;
  targetType: string;
  targetId: string;
  targetUrl: string;
  showPreviews: boolean;
  /** Only ever set for personal messages/mentions; dropped without previews. */
  preview?: string | null;
  critical?: boolean;
  tag?: string;
}

export interface PushPayload {
  type: NotificationKind;
  title: string;
  targetType: string;
  targetId: string;
  url: string;
  critical: boolean;
  /** Collapse tag: a newer push for the same thing replaces this one. */
  tag?: string;
  preview?: string;
}

/**
 * The wire payload carries a type, a short title and a target id. Content is
 * included only when the recipient enabled previews, and never for aggregate
 * or announcement items.
 */
export function buildPushPayload(input: PushPayloadInput): PushPayload {
  const payload: PushPayload = {
    type: input.kind,
    title: input.title,
    targetType: input.targetType,
    targetId: input.targetId,
    url: input.targetUrl,
    critical: Boolean(input.critical),
  };
  if (input.tag) payload.tag = input.tag;
  if (input.showPreviews && input.preview) payload.preview = input.preview;
  return payload;
}

/** Deep link for a target, always rooted inside the app. */
export function notificationTargetUrl(targetType: string, targetId: string): string {
  switch (targetType) {
    case "Post":
      return `/p/${targetId}`;
    case "Comment":
      return `/p/${targetId}`;
    case "Profile":
      return `/profile/${targetId}`;
    case "Conversation":
      return `/inbox/${targetId}`;
    case "Event":
      return `/events/${targetId}`;
    case "Community":
      return `/c/${targetId}`;
    case "Audience":
      return `/notifications?open=${targetId}`;
    case "Announcement":
      return `/official/a/${targetId}`;
    case "Status":
      return "/notifications";
    default:
      return "/notifications";
  }
}

export function unreadBadge(count: number): string {
  if (count <= 0) return "";
  return count > 99 ? "99+" : String(count);
}
