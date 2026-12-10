"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStudent } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { writeAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/security/rate-limit";
import { saveNotificationPreferences } from "@/lib/notifications/preferences";
import { sendTestPush } from "@/lib/push/subscriptions";
import { pushConfigured } from "@/lib/push/web-push";
import type { FormState } from "@/lib/action-state";
import type { NotificationCategory } from "@prisma/client";

const categories = [
  "REPLIES_MENTIONS",
  "NEW_FOLLOWERS",
  "MESSAGES",
  "EVENT_REMINDERS",
  "COMMUNITY",
  "ANNOUNCEMENTS",
  "AUDIENCE_POSTS",
] as const satisfies readonly NotificationCategory[];

function minutes(value: unknown, fallback: number): number {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return fallback;
  const [hours, mins] = value.split(":").map(Number);
  if (hours === undefined || mins === undefined || hours > 23 || mins > 59) return fallback;
  return hours * 60 + mins;
}

export async function updateNotificationSettingsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireStudent("/settings/notifications");
  const limit = await rateLimit("notificationPreference", user.id);
  if (!limit.success) return { error: "Give it a moment, then try again." };

  const quiet = formData.get("quietHoursEnabled") === "on";
  const start = minutes(formData.get("quietHoursStart"), 22 * 60);
  const end = minutes(formData.get("quietHoursEnd"), 7 * 60);
  const timeZone = z
    .string()
    .max(64)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en-GB", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Unknown timezone")
    .safeParse(formData.get("timeZone") ?? user.university.timezone ?? "Africa/Lagos");
  if (!timeZone.success) return { error: "Choose a valid timezone." };

  const patch = {
    repliesMentions: formData.get("category:REPLIES_MENTIONS") === "on",
    newFollowers: formData.get("category:NEW_FOLLOWERS") === "on",
    messages: formData.get("category:MESSAGES") === "on",
    eventReminders: formData.get("category:EVENT_REMINDERS") === "on",
    community: formData.get("category:COMMUNITY") === "on",
    announcements: formData.get("category:ANNOUNCEMENTS") === "on",
    audiencePosts: formData.get("category:AUDIENCE_POSTS") === "on",
    pushLevel: formData.get("pushLevel") === "on",
    pushDepartment: formData.get("pushDepartment") === "on",
    quietHoursEnabled: quiet,
    quietHoursStart: start,
    quietHoursEnd: end,
    timeZone: timeZone.data,
    showPreviews: formData.get("showPreviews") === "on",
  };

  const db = tenantDb(user.universityId);
  await saveNotificationPreferences(db, user.id, user.universityId, patch, user.university.timezone ?? "Africa/Lagos");
  await writeAudit({
    actorId: user.id,
    universityId: user.universityId,
    action: "account.notifications_updated",
    targetType: "User",
    targetId: user.id,
    metadata: {
      categories: categories.map((category) => ({
        category,
        enabled: formData.get(`category:${category}`) === "on",
      })),
      pushLevel: patch.pushLevel,
      pushDepartment: patch.pushDepartment,
      quietHours: quiet,
      previews: patch.showPreviews,
    },
  }).catch(() => undefined);
  revalidatePath("/settings/notifications");
  revalidatePath("/notifications");
  return { ok: true, message: "Notification settings saved." };
}

export async function sendTestNotificationAction(): Promise<FormState> {
  const user = await requireStudent("/settings/notifications");
  const limit = await rateLimit("testNotification", user.id);
  if (!limit.success) {
    return { error: "You've sent five test notifications today. Try again tomorrow." };
  }
  if (!pushConfigured()) {
    return { error: "Push isn't configured on this deployment yet. In-app notifications still work." };
  }
  const db = tenantDb(user.universityId);
  const result = await sendTestPush(db, user.universityId, user.id);
  if (result.sent === 0) {
    return { error: "No registered device answered. Turn on push on this device and try again." };
  }
  await writeAudit({
    actorId: user.id,
    universityId: user.universityId,
    action: "notifications.test_push",
    targetType: "User",
    targetId: user.id,
    metadata: { sent: result.sent },
  }).catch(() => undefined);
  return { ok: true, message: "Test notification sent." };
}
