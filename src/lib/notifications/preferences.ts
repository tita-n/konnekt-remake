import "server-only";
import type { NotificationCategory } from "@prisma/client";
import type { TenantClient } from "@/lib/db/tenant";
import {
  DEFAULT_PREFERENCES,
  MANDATORY_CATEGORIES,
  type PreferenceShape,
} from "./catalog";

/**
 * Preferences are created lazily. A missing row means "the defaults", so the
 * product never needs a backfill and a brand-new account already has a working
 * notification center.
 */
export async function getNotificationPreferences(
  db: TenantClient,
  userId: string,
  fallbackTimeZone = DEFAULT_PREFERENCES.timeZone,
): Promise<PreferenceShape> {
  const row = await db.notificationPreference.findUnique({ where: { userId } });
  if (!row) return { ...DEFAULT_PREFERENCES, timeZone: fallbackTimeZone };
  return {
    repliesMentions: row.repliesMentions,
    newFollowers: row.newFollowers,
    messages: row.messages,
    eventReminders: row.eventReminders,
    community: row.community,
    announcements: row.announcements,
    audiencePosts: row.audiencePosts,
    pushLevel: row.pushLevel,
    pushDepartment: row.pushDepartment,
    quietHoursEnabled: row.quietHoursEnabled,
    quietHoursStart: row.quietHoursStart,
    quietHoursEnd: row.quietHoursEnd,
    timeZone: row.timeZone,
    showPreviews: row.showPreviews,
  };
}

export type PreferenceUpdate = Partial<PreferenceShape> & {
  /** Optional per-category flags sent as one map from the settings form. */
  categories?: Partial<Record<NotificationCategory, boolean>>;
};

const CATEGORY_FIELD: Partial<Record<NotificationCategory, keyof PreferenceShape>> = {
  REPLIES_MENTIONS: "repliesMentions",
  NEW_FOLLOWERS: "newFollowers",
  MESSAGES: "messages",
  EVENT_REMINDERS: "eventReminders",
  COMMUNITY: "community",
  ANNOUNCEMENTS: "announcements",
  AUDIENCE_POSTS: "audiencePosts",
};

export async function saveNotificationPreferences(
  db: TenantClient,
  userId: string,
  universityId: string,
  patch: PreferenceUpdate,
  fallbackTimeZone = DEFAULT_PREFERENCES.timeZone,
): Promise<PreferenceShape> {
  const current = await getNotificationPreferences(db, userId, fallbackTimeZone);
  const next: PreferenceShape = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (key === "categories") continue;
    if (key in DEFAULT_PREFERENCES && typeof value === typeof DEFAULT_PREFERENCES[key as keyof PreferenceShape]) {
      // `in` and the type check keep an unexpected body from writing a new field.
      (next as unknown as Record<string, unknown>)[key] = value;
    }
  }
  if (patch.categories) {
    for (const [category, enabled] of Object.entries(patch.categories)) {
      if (MANDATORY_CATEGORIES.has(category as NotificationCategory)) continue;
      const field = CATEGORY_FIELD[category as NotificationCategory];
      if (field && typeof enabled === "boolean") {
        (next as unknown as Record<string, unknown>)[field] = enabled;
      }
    }
  }
  next.quietHoursStart = clampMinute(next.quietHoursStart);
  next.quietHoursEnd = clampMinute(next.quietHoursEnd);
  if (next.quietHoursStart === next.quietHoursEnd) {
    // A zero-length window would silently disable quiet hours; keep the default.
    next.quietHoursStart = DEFAULT_PREFERENCES.quietHoursStart;
    next.quietHoursEnd = DEFAULT_PREFERENCES.quietHoursEnd;
  }

  await db.notificationPreference.upsert({
    where: { userId },
    create: {
      universityId,
      userId,
      ...next,
    },
    update: next,
  });
  return next;
}

function clampMinute(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  return ((rounded % 1440) + 1440) % 1440;
}
