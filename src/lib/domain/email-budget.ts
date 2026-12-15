/**
 * Email budget and resend policy, shared by the sender, the signup screens and
 * the pilot metrics. Pure functions only: the same numbers decide whether a
 * code is sent and what an admin sees.
 */
import { capacityBand, type CapacityBand } from "./pilot-metrics";

/** Defaults stay just under the provider's free plan (100/day, 3,000/month). */
export const EMAIL_BUDGET_DEFAULTS = { daily: 90, monthly: 2700 } as const;

/** One code per address and purpose per minute; the UI shows the remainder. */
export const EMAIL_RESEND_COOLDOWN_SECONDS = 60;

export interface EmailBudgetUsage {
  /** UTC day key, e.g. 2026-12-14. */
  dayKey: string;
  /** UTC month key, e.g. 2026-12. */
  monthKey: string;
  daily: { used: number; limit: number };
  monthly: { used: number; limit: number };
}

/** Both windows must have room. A zero limit means "do not send at all". */
export function emailBudgetExhausted(usage: Pick<EmailBudgetUsage, "daily" | "monthly">): boolean {
  return (
    usage.daily.limit <= usage.daily.used ||
    usage.monthly.limit <= usage.monthly.used ||
    usage.daily.limit <= 0 ||
    usage.monthly.limit <= 0
  );
}

export function emailBudgetBand(used: number, limit: number): CapacityBand {
  return capacityBand(used, limit);
}

export const EMAIL_BUDGET_NOTE: Record<CapacityBand, string> = {
  comfortable: "There is room for today's verification mail.",
  watch: "Three quarters of the budget is used. Pause bulk invitations before the next wave.",
  tight: "Almost exhausted. Signup verification will pause when it runs out.",
  full: "Exhausted. Signup verification is paused until the next UTC day; security mail still sends.",
};

/**
 * Seconds still to wait before another code may be sent to this address.
 * `lastSentAt` is the newest unconsumed code for the address and purpose.
 */
export function resendCooldownRemaining(
  lastSentAt: Date | string | number | null | undefined,
  now: Date = new Date(),
): number {
  if (!lastSentAt) return 0;
  const sent = lastSentAt instanceof Date ? lastSentAt.getTime() : new Date(lastSentAt).getTime();
  if (!Number.isFinite(sent)) return 0;
  const elapsed = Math.floor((now.getTime() - sent) / 1000);
  if (elapsed >= EMAIL_RESEND_COOLDOWN_SECONDS) return 0;
  return Math.max(1, EMAIL_RESEND_COOLDOWN_SECONDS - elapsed);
}

/** Signup waves per UTC day: a second, smaller cap inside the total cap. */
export function dailySignupCapReached(signupsToday: number, cap: number): boolean {
  if (!Number.isFinite(cap) || cap <= 0) return true;
  return signupsToday >= cap;
}

export function utcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function utcMonthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}
