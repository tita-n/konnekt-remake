import "server-only";
import type { TenantClient } from "@/lib/db/tenant";
import { enqueueNotification } from "@/lib/notifications/producers";

/**
 * Bounded reminder windows. A five-minute scheduler run picks up an event once
 * when it enters the window; the outbox dedupe key makes repeat runs harmless.
 */
export const REMINDER_HOUR_WINDOW_MS = 60 * 60 * 1000;
export const REMINDER_START_WINDOW_MS = 5 * 60 * 1000;

export function reminderWindows(now: Date): {
  hourFrom: Date;
  hourTo: Date;
  startFrom: Date;
  startTo: Date;
} {
  return {
    hourFrom: now,
    hourTo: new Date(now.getTime() + REMINDER_HOUR_WINDOW_MS),
    startFrom: new Date(now.getTime() - REMINDER_START_WINDOW_MS),
    startTo: now,
  };
}

export async function scheduleDueEventReminders(
  db: TenantClient,
  universityId: string,
  now = new Date(),
): Promise<{ queuedHour: number; queuedStart: number }> {
  const windows = reminderWindows(now);
  const [hourEvents, startEvents] = await Promise.all([
    db.event.findMany({
      where: { status: "SCHEDULED", startsAt: { gt: windows.hourFrom, lte: windows.hourTo } },
      select: { id: true, title: true },
      take: 100,
    }),
    db.event.findMany({
      where: { status: "SCHEDULED", startsAt: { gt: windows.startFrom, lte: windows.startTo } },
      select: { id: true, title: true },
      take: 100,
    }),
  ]);
  let queuedHour = 0;
  let queuedStart = 0;
  for (const event of hourEvents) {
    const rsvps = await db.eventRsvp.findMany({
      where: { eventId: event.id, status: { in: ["GOING", "INTERESTED"] } },
      select: { userId: true },
    });
    if (rsvps.length === 0) continue;
    const row = await enqueueNotification(db, {
      universityId,
      kind: "EVENT_REMINDER_HOUR",
      category: "EVENT_REMINDERS",
      dedupeKey: `event-reminder-hour:${event.id}`,
      payload: {
        completeTitle: true,
        recipients: rsvps.map((rsvp) => rsvp.userId),
        title: `${event.title} starts in about an hour`,
        targetType: "Event",
        targetId: event.id,
        eventId: event.id,
      },
    });
    if (row) queuedHour += 1;
  }
  for (const event of startEvents) {
    const rsvps = await db.eventRsvp.findMany({
      where: { eventId: event.id, status: { in: ["GOING", "INTERESTED"] } },
      select: { userId: true },
    });
    if (rsvps.length === 0) continue;
    const row = await enqueueNotification(db, {
      universityId,
      kind: "EVENT_REMINDER_START",
      category: "EVENT_REMINDERS",
      dedupeKey: `event-reminder-start:${event.id}`,
      payload: {
        completeTitle: true,
        recipients: rsvps.map((rsvp) => rsvp.userId),
        title: `${event.title} is starting now`,
        targetType: "Event",
        targetId: event.id,
        eventId: event.id,
      },
    });
    if (row) queuedStart += 1;
  }
  return { queuedHour, queuedStart };
}
