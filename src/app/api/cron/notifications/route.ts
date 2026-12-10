import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
// Cron infrastructure must enumerate universities before entering tenant scope.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { rateLimit } from "@/lib/security/rate-limit";
import {
  dispatchAudienceAggregates,
  purgeNotificationData,
  runNotificationDispatcher,
  sendQuietSummaries,
} from "@/lib/notifications/dispatch";
import { scheduleDueEventReminders } from "@/lib/services/event-reminders";

function secretMatches(provided: string | null): boolean {
  const expected = process.env.NOTIFICATION_DISPATCH_SECRET;
  // Fail closed in production: a missing secret is never "open".
  if (!expected) return process.env.NODE_ENV !== "production";
  if (!provided) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

async function run(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const limit = await rateLimit("notificationDispatcher", ip);
  if (!limit.success) {
    return Response.json({ error: "Too many requests." }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  const header = request.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  const provided = bearer ?? new URL(request.url).searchParams.get("secret");
  if (!secretMatches(provided)) {
    return Response.json({ error: "Not authorised." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const universities = await platformDb.university.findMany({ select: { id: true } });
  const totals = { processed: 0, delivered: 0, failed: 0, reminderHour: 0, reminderStart: 0, scopes: 0, pushes: 0, purged: 0 };
  for (const university of universities) {
    const db = tenantDb(university.id);
    const reminders = await scheduleDueEventReminders(db, university.id).catch(() => ({ queuedHour: 0, queuedStart: 0 }));
    totals.reminderHour += reminders.queuedHour;
    totals.reminderStart += reminders.queuedStart;
    const dispatched = await runNotificationDispatcher(university.id, { limit: 50 }).catch(() => ({
      processed: 0,
      delivered: 0,
      failed: 0,
    }));
    totals.processed += dispatched.processed;
    totals.delivered += dispatched.delivered;
    totals.failed += dispatched.failed;
    await sendQuietSummaries(university.id).catch(() => ({ summaries: 0 }));
    const aggregates = await dispatchAudienceAggregates(university.id).catch(() => ({ scopes: 0, pushes: 0 }));
    totals.scopes += aggregates.scopes;
    totals.pushes += aggregates.pushes;
    const purged = await purgeNotificationData(db).catch(() => ({ notifications: 0 }));
    totals.purged += purged.notifications;
  }
  return Response.json(totals, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
