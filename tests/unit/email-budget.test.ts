import { describe, expect, it } from "vitest";
import {
  dailySignupCapReached,
  EMAIL_BUDGET_DEFAULTS,
  EMAIL_RESEND_COOLDOWN_SECONDS,
  emailBudgetBand,
  emailBudgetExhausted,
  resendCooldownRemaining,
  utcDayKey,
  utcMonthKey,
} from "@/lib/domain/email-budget";

describe("email budget rules", () => {
  it("defaults under the provider's free plan", () => {
    expect(EMAIL_BUDGET_DEFAULTS.daily).toBeLessThan(100);
    expect(EMAIL_BUDGET_DEFAULTS.monthly).toBeLessThan(3000);
  });

  it("is exhausted when either window is spent or the limit is zero", () => {
    const room = { daily: { used: 10, limit: 90 }, monthly: { used: 100, limit: 2700 } };
    expect(emailBudgetExhausted(room)).toBe(false);
    expect(emailBudgetExhausted({ ...room, daily: { used: 90, limit: 90 } })).toBe(true);
    expect(emailBudgetExhausted({ ...room, monthly: { used: 2700, limit: 2700 } })).toBe(true);
    expect(emailBudgetExhausted({ ...room, daily: { used: 0, limit: 0 } })).toBe(true);
  });

  it("reports the remaining resend cooldown, never a negative wait", () => {
    const now = new Date("2026-12-14T10:00:00.000Z");
    expect(resendCooldownRemaining(null, now)).toBe(0);
    expect(resendCooldownRemaining(new Date(now.getTime() - 10_000), now)).toBe(50);
    expect(resendCooldownRemaining(new Date(now.getTime() - 60_000), now)).toBe(0);
    expect(resendCooldownRemaining(new Date(now.getTime() - 120_000), now)).toBe(0);
    expect(resendCooldownRemaining(now, now)).toBe(EMAIL_RESEND_COOLDOWN_SECONDS);
  });

  it("bands usage like campus capacity", () => {
    expect(emailBudgetBand(0, 90)).toBe("comfortable");
    expect(emailBudgetBand(70, 90)).toBe("watch");
    expect(emailBudgetBand(85, 90)).toBe("tight");
    expect(emailBudgetBand(90, 90)).toBe("full");
  });

  it("closes the daily wave at the cap and treats a zero cap as closed", () => {
    expect(dailySignupCapReached(39, 40)).toBe(false);
    expect(dailySignupCapReached(40, 40)).toBe(true);
    expect(dailySignupCapReached(41, 40)).toBe(true);
    expect(dailySignupCapReached(0, 0)).toBe(true);
  });

  it("uses UTC day and month windows", () => {
    const late = new Date("2026-12-14T23:59:59.000Z");
    expect(utcDayKey(late)).toBe("2026-12-14");
    expect(utcMonthKey(late)).toBe("2026-12");
  });
});
