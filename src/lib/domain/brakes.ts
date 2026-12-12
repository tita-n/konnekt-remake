/**
 * Pilot brakes: global read-only mode, per-university kill switches and the
 * signup cap. Pure decisions so the server guard, the admin UI and tests agree.
 */

export const FEATURE_KEYS = [
  "posting",
  "comments",
  "messaging",
  "events",
  "uploads",
  "notifications",
  "push",
  "signups",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  posting: "Posting, reactions and follows",
  comments: "Comments",
  messaging: "Messaging",
  events: "Event creation and RSVPs",
  uploads: "Image and file uploads",
  notifications: "In-app notifications",
  push: "Push notifications",
  signups: "New sign-ups",
};

/** A write category. Exempt kinds keep working in read-only mode. */
export const WRITE_KINDS = [
  "post",
  "comment",
  "message",
  "event",
  "upload",
  "notification",
  "push",
  "signup",
  "auth",
  "export",
  "deletion",
  "appeal",
  "support",
] as const;

export type WriteKind = (typeof WRITE_KINDS)[number];

const KIND_FEATURE: Partial<Record<WriteKind, FeatureKey>> = {
  post: "posting",
  comment: "comments",
  message: "messaging",
  event: "events",
  upload: "uploads",
  notification: "notifications",
  push: "push",
  signup: "signups",
};

const EXEMPT_IN_READ_ONLY = new Set<WriteKind>(["auth", "export", "deletion", "appeal", "support"]);

export interface BrakeFlags {
  readOnly: boolean;
  /** Global switches. A missing key means enabled. */
  global: Partial<Record<FeatureKey, boolean>>;
  /** Per-university switches. A missing key means enabled. */
  university?: Partial<Record<FeatureKey, boolean>>;
}

export interface WriteBlock {
  code: "read_only" | "feature_off";
  feature?: FeatureKey;
  message: string;
}

export function parseFeatureFlags(raw: unknown): Partial<Record<FeatureKey, boolean>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const result: Partial<Record<FeatureKey, boolean>> = {};
  for (const key of FEATURE_KEYS) {
    if (typeof value[key] === "boolean") result[key] = value[key];
  }
  return result;
}

/**
 * Precedence: global read-only, then global switch, then university switch.
 * Returns null when the write is allowed.
 */
export function resolveWriteBlock(kind: WriteKind, flags: BrakeFlags): WriteBlock | null {
  if (flags.readOnly && !EXEMPT_IN_READ_ONLY.has(kind)) {
    return {
      code: "read_only",
      message: "Konnekt is read-only right now for maintenance. Reading, signing in and exporting your data still work.",
    };
  }
  const feature = KIND_FEATURE[kind];
  if (!feature) return null;
  if (flags.global[feature] === false || flags.university?.[feature] === false) {
    return {
      code: "feature_off",
      feature,
      message: FEATURE_MESSAGES[feature],
    };
  }
  return null;
}

const FEATURE_MESSAGES: Record<FeatureKey, string> = {
  posting: "Posting is paused right now. You can still read and catch up.",
  comments: "Comments are paused right now. You can still read the conversation.",
  messaging: "Messaging is paused right now. You can still read your chats.",
  events: "Events are paused right now. You can still read existing events.",
  uploads: "Uploads are paused right now. You can still browse images.",
  notifications: "Notifications are paused right now.",
  push: "Push notifications are paused right now.",
  signups: "New sign-ups are paused right now. Join the waitlist and we'll email you.",
};

export function signupCapReached(verifiedOrPending: number, cap: number): boolean {
  return verifiedOrPending >= cap;
}

export function normaliseCap(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100_000) return null;
  return parsed;
}

export const BANNER_SEVERITIES = ["INFO", "WARNING", "CRITICAL"] as const;
export type BannerSeverity = (typeof BANNER_SEVERITIES)[number];

export function normaliseBanner(input: { message?: string | null; severity?: string | null }): {
  message: string | null;
  severity: BannerSeverity;
} {
  const message = input.message?.trim().slice(0, 280) || null;
  const severity = BANNER_SEVERITIES.includes(input.severity as BannerSeverity)
    ? (input.severity as BannerSeverity)
    : "INFO";
  return { message, severity };
}
