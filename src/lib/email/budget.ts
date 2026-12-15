import "server-only";
import { env } from "@/lib/env";
import { platformDb } from "@/lib/db/platform";
import {
  emailBudgetExhausted,
  utcDayKey,
  utcMonthKey,
  type EmailBudgetUsage,
} from "@/lib/domain/email-budget";

/**
 * Account-wide email counters. Resend's free plan is per account, not per
 * campus, so the counters are platform rows and every sender shares them.
 *
 * A send first claims a slot in the day and month windows. The increment is
 * conditional in one statement, so concurrent requests cannot both take the
 * last slot. Security mail (password reset) is never refused; it still counts.
 */
export type EmailPriority = "security" | "critical" | "non_critical";

interface CounterRow {
  count: number;
}

async function bump(scope: "day" | "month", windowKey: string, limit: number | null): Promise<boolean> {
  const id = `${scope}:${windowKey}`;
  const rows =
    limit === null
      ? await platformDb.$queryRaw<CounterRow[]>`
          INSERT INTO "EmailSendCounter" (id, scope, "windowKey", count, "updatedAt")
          VALUES (${id}, ${scope}, ${windowKey}, 1, NOW())
          ON CONFLICT (scope, "windowKey")
          DO UPDATE SET count = "EmailSendCounter".count + 1, "updatedAt" = NOW()
          RETURNING count`
      : await platformDb.$queryRaw<CounterRow[]>`
          INSERT INTO "EmailSendCounter" (id, scope, "windowKey", count, "updatedAt")
          VALUES (${id}, ${scope}, ${windowKey}, 1, NOW())
          ON CONFLICT (scope, "windowKey")
          DO UPDATE SET count = "EmailSendCounter".count + 1, "updatedAt" = NOW()
          WHERE "EmailSendCounter".count < ${limit}
          RETURNING count`;
  return rows.length > 0;
}

async function release(scope: "day" | "month", windowKey: string): Promise<void> {
  await platformDb.$executeRaw`
    UPDATE "EmailSendCounter" SET count = GREATEST(count - 1, 0), "updatedAt" = NOW()
    WHERE scope = ${scope} AND "windowKey" = ${windowKey}`;
}

/**
 * Take one slot for a send. Returns false when the budget is exhausted and the
 * message is not security-critical. Callers that return false must not send.
 */
export async function claimEmailSlot(
  priority: EmailPriority,
  options: { now?: Date } = {},
): Promise<boolean> {
  const now = options.now ?? new Date();
  const day = utcDayKey(now);
  const month = utcMonthKey(now);

  if (priority === "security") {
    await bump("day", day, null);
    await bump("month", month, null);
    return true;
  }

  const dayKey = await bump("day", day, env.EMAIL_DAILY_BUDGET);
  if (!dayKey) return false;
  const monthKey = await bump("month", month, env.EMAIL_MONTHLY_BUDGET);
  if (!monthKey) {
    await release("day", day);
    return false;
  }
  return true;
}

async function readCount(scope: "day" | "month", windowKey: string): Promise<number> {
  const row = await platformDb.emailSendCounter.findUnique({
    where: { scope_windowKey: { scope, windowKey } },
    select: { count: true },
  });
  return row?.count ?? 0;
}

/** Current usage in both windows, for the metrics page and the paused state. */
export async function getEmailBudgetUsage(now: Date = new Date()): Promise<EmailBudgetUsage> {
  const dayKey = utcDayKey(now);
  const monthKey = utcMonthKey(now);
  const [dayUsed, monthUsed] = await Promise.all([readCount("day", dayKey), readCount("month", monthKey)]);
  return {
    dayKey,
    monthKey,
    daily: { used: dayUsed, limit: env.EMAIL_DAILY_BUDGET },
    monthly: { used: monthUsed, limit: env.EMAIL_MONTHLY_BUDGET },
  };
}

export async function isEmailBudgetExhausted(now: Date = new Date()): Promise<boolean> {
  return emailBudgetExhausted(await getEmailBudgetUsage(now));
}
