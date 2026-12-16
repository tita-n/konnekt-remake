import "server-only";
// Retention sweeps are account-level and run from the daily cron with no
// session; the rows span every campus by design.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { writeAudit } from "@/lib/audit";
import { deletePrivateImage } from "@/lib/media/private-store";

/**
 * Daily retention sweep, called from the existing account-purge cron (no new
 * schedule). Every step is a bounded, idempotent delete keyed on time, so a
 * retry or an overlapping run deletes each row at most once. One audit row is
 * written only when something was actually removed, with counts and no ids.
 */
export const RETENTION_POLICY = {
  /** Consumed codes are useless immediately; keep an hour for debugging. */
  consumedEmailCodeHours: 1,
  /** Unconsumed codes are dead after their expiry; keep a day for support. */
  expiredEmailCodeHours: 24,
  /** Resolved or closed support cases are removed after this review period. */
  supportCaseDays: 90,
} as const;

const BATCH = 200;

export interface RetentionSweepResult {
  expiredSessions: number;
  consumedEmailCodes: number;
  expiredSignupDrafts: number;
  supportCases: number;
  total: number;
}

export async function sweepRetention(now: Date = new Date()): Promise<RetentionSweepResult> {
  const result: RetentionSweepResult = {
    expiredSessions: 0,
    consumedEmailCodes: 0,
    expiredSignupDrafts: 0,
    supportCases: 0,
    total: 0,
  };

  // 1. Sessions past expiry. Revoked-but-unexpired sessions are kept until
  // their natural expiry; the purge of a deleted account removes its own.
  const sessions = await platformDb.session.deleteMany({ where: { expiresAt: { lt: now } } });
  result.expiredSessions = sessions.count;

  // 2. Consumed email codes older than an hour, and any code that expired more
  // than a day ago (used or not, e.g. a code issued but never entered).
  const consumedCutoff = new Date(now.getTime() - RETENTION_POLICY.consumedEmailCodeHours * 60 * 60 * 1000);
  const expiredCutoff = new Date(now.getTime() - RETENTION_POLICY.expiredEmailCodeHours * 60 * 60 * 1000);
  const codes = await platformDb.emailCode.deleteMany({
    where: {
      OR: [{ consumedAt: { lt: consumedCutoff } }, { expiresAt: { lt: expiredCutoff } }],
    },
  });
  result.consumedEmailCodes = codes.count;

  // 3. Expired signup drafts, including any private ID image they staged.
  for (;;) {
    const drafts = await platformDb.signupDraft.findMany({
      where: { expiresAt: { lt: now } },
      select: { id: true, idImageRef: true },
      take: BATCH,
    });
    if (drafts.length === 0) break;
    for (const draft of drafts) {
      if (draft.idImageRef) await deletePrivateImage(draft.idImageRef).catch(() => undefined);
    }
    const deleted = await platformDb.signupDraft.deleteMany({
      where: { id: { in: drafts.map((draft) => draft.id) } },
    });
    result.expiredSignupDrafts += deleted.count;
    if (drafts.length < BATCH) break;
  }

  // 4. Support cases resolved or closed more than 90 days ago. Open cases are
  // never swept, however old: an unanswered student is not stale data.
  const supportCutoff = new Date(now.getTime() - RETENTION_POLICY.supportCaseDays * 24 * 60 * 60 * 1000);
  for (;;) {
    const cases = await platformDb.supportCase.findMany({
      where: {
        status: { in: ["RESOLVED", "CLOSED"] },
        updatedAt: { lt: supportCutoff },
      },
      select: { id: true, screenshotRef: true },
      take: BATCH,
    });
    if (cases.length === 0) break;
    for (const supportCase of cases) {
      if (supportCase.screenshotRef) await deletePrivateImage(supportCase.screenshotRef).catch(() => undefined);
    }
    const deleted = await platformDb.supportCase.deleteMany({
      where: { id: { in: cases.map((supportCase) => supportCase.id) } },
    });
    result.supportCases += deleted.count;
    if (cases.length < BATCH) break;
  }

  result.total =
    result.expiredSessions + result.consumedEmailCodes + result.expiredSignupDrafts + result.supportCases;

  if (result.total > 0) {
    await writeAudit({
      actorId: null,
      universityId: null,
      action: "retention.swept",
      targetType: "Retention",
      metadata: { ...result },
    });
  }
  return result;
}
