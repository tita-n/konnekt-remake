import "server-only";
import type { NotificationCategory, NotificationKind, Prisma } from "@prisma/client";
import { tenantDb, type TenantClient } from "@/lib/db/tenant";
import { KIND_CATEGORY, MENTION_RECIPIENT_CAP, NOTIFICATION_RETENTION_DAYS, type PreferenceShape } from "./catalog";
import { scheduleOutboxDelivery } from "./schedule";
import { assertWrite } from "@/lib/services/brakes";

/**
 * Producer side of the notification outbox.
 *
 * A producer only describes WHAT happened and WHO should hear about it. The
 * dispatcher decides whether the recipient may still see it, whether their
 * preferences allow it and whether a push is affordable. Nothing is fanned out
 * inside the business request.
 */
export interface NotificationPayload {
  /** Explicit recipients, already authorized by the producing service. */
  recipients: string[];
  /** Short sentence without the actor's name: "mentioned you in a post". */
  title: string;
  /** True when `title` is already a complete sentence (no actor prefix). */
  completeTitle?: boolean;
  /** Optional preview text, only ever included when the recipient opts in. */
  preview?: string | null;
  targetType: string;
  targetId: string;
  /** Exact in-app deep link, including a comment anchor when one exists. */
  targetUrl?: string;
  /** Targets used for the send-time visibility re-check. */
  postId?: string | null;
  commentId?: string | null;
  communityId?: string | null;
  eventId?: string | null;
  conversationId?: string | null;
  /** The specific message behind a collapsed conversation row (previews only). */
  messageId?: string | null;
  critical?: boolean;
  /** Shadow rows carry no in-app value until the dispatcher materializes them. */
  audienceScope?: "LEVEL" | "DEPARTMENT" | null;
  /** Announcements are broadcasts: push only, never a row per recipient. */
  broadcast?: {
    announcementId: string;
    audienceKind: string;
    audiencePath: string[];
    audienceLevels: number[];
    critical: boolean;
  };
}

export interface EnqueueInput {
  universityId: string;
  kind: NotificationKind;
  actorId?: string | null;
  actorName?: string | null;
  category?: NotificationCategory;
  dedupeKey: string;
  scheduledFor?: Date;
  payload: NotificationPayload;
}

/** Write one outbox row. Call inside the business transaction when the event is
 *  important; a lost row must roll the business write back with it. */
export async function enqueueNotification(
  db: TenantClient,
  input: EnqueueInput,
): Promise<{ id: string } | null> {
  // A switched-off notifications category skips the outbox row; the business
  // write has already committed and must not fail because of a preference.
  try {
    await assertWrite("notification", input.universityId);
  } catch {
    return null;
  }
  const recipients = [...new Set(input.payload.recipients.filter(Boolean))];
  if (recipients.length === 0 && !input.payload.broadcast) return null;
  const capped =
    input.kind === "MENTION" ? recipients.slice(0, MENTION_RECIPIENT_CAP) : recipients;
  if (capped.length === 0) return null;
  const payload: NotificationPayload & { actorName?: string | null } = {
    ...input.payload,
    recipients: capped,
    actorName: input.actorName ?? null,
  };
  try {
    const row = await db.notificationOutbox.create({
      data: {
        universityId: input.universityId,
        kind: input.kind,
        category: input.category ?? KIND_CATEGORY[input.kind],
        actorId: input.actorId ?? null,
        dedupeKey: input.dedupeKey,
        scheduledFor: input.scheduledFor ?? new Date(),
        payload: payload as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    scheduleOutboxDelivery(input.universityId, row.id);
    return row;
  } catch (error) {
    // A duplicate dedupe key means the same event already enqueued; that is a
    // success, not a reason to fail the user's write.
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}

/** Non-critical producers: enqueue after the transaction commits. */
export async function enqueueAfterCommit(universityId: string, input: EnqueueInput): Promise<void> {
  await enqueueNotification(tenantDb(universityId), input).catch(() => undefined);
}

export function dedupeFor(kind: NotificationKind, targetId: string, recipientId: string, suffix = ""): string {
  return `${kind.toLowerCase()}:${targetId}:${recipientId}${suffix ? `:${suffix}` : ""}`;
}

export function expiresAt(now = new Date()): Date {
  return new Date(now.getTime() + NOTIFICATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** Broadcast pushes are not stored per recipient; this marker says the payload
 *  should be expanded against an audience at send time. */
export function audienceMarker(scope: "LEVEL" | "DEPARTMENT", key: string): string {
  return `${scope}:${key}`;
}

export { KIND_CATEGORY };
export type { PreferenceShape };
