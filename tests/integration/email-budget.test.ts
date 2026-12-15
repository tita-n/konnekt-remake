import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "@/lib/env";
import { issueEmailCode } from "@/lib/services/email-codes";
import { claimEmailSlot } from "@/lib/email/budget";
import { utcDayKey, utcMonthKey } from "@/lib/domain/email-budget";

const db = new PrismaClient();
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const email = `budget-${suffix}@email-budget.test`;
const day = utcDayKey();
const month = utcMonthKey();

async function setCounter(scope: "day" | "month", windowKey: string, count: number) {
  await db.emailSendCounter.upsert({
    where: { scope_windowKey: { scope, windowKey } },
    create: { id: `${scope}:${windowKey}`, scope, windowKey, count },
    update: { count },
  });
}

afterAll(async () => {
  await db.emailCode.deleteMany({ where: { email } });
  await db.emailSendCounter.deleteMany({ where: { scope: "day", windowKey: day } });
  await db.emailSendCounter.deleteMany({ where: { scope: "month", windowKey: month } });
  await db.$disconnect();
});

describe("email budget and resend cooldown", () => {
  it("refuses a second code inside the cooldown and keeps one valid row", async () => {
    await setCounter("day", day, 0);
    await setCounter("month", month, 0);

    const first = await issueEmailCode({ email, purpose: "SIGNUP_EMAIL" });
    expect(first.ok).toBe(true);

    const second = await issueEmailCode({ email, purpose: "SIGNUP_EMAIL" });
    expect(second).toMatchObject({ ok: false, reason: "cooldown" });
    if (!second.ok && second.reason === "cooldown") expect(second.retryAfterSeconds).toBeGreaterThan(0);

    const live = await db.emailCode.count({ where: { email, consumedAt: null } });
    expect(live).toBe(1);
  });

  it("pauses verification when the day is spent and leaves no dead code", async () => {
    await setCounter("day", day, env.EMAIL_DAILY_BUDGET);

    const result = await issueEmailCode({ email: `paused-${suffix}@email-budget.test`, purpose: "PASSWORD_RESET" });
    // PASSWORD_RESET is a security purpose, so it still sends even when spent.
    expect(result.ok).toBe(true);

    const signup = await issueEmailCode({ email: `paused-${suffix}@email-budget.test`, purpose: "SIGNUP_EMAIL" });
    expect(signup).toMatchObject({ ok: false, reason: "budget" });
    const dead = await db.emailCode.count({
      where: { email: `paused-${suffix}@email-budget.test`, consumedAt: null },
    });
    expect(dead).toBe(1); // only the security code remains
  });

  it("never refuses security mail, but counts it", async () => {
    await setCounter("day", day, env.EMAIL_DAILY_BUDGET);
    expect(await claimEmailSlot("security")).toBe(true);
    const row = await db.emailSendCounter.findUnique({
      where: { scope_windowKey: { scope: "day", windowKey: day } },
    });
    expect(row?.count).toBe(env.EMAIL_DAILY_BUDGET + 1);
  });

  it("refuses non-critical mail at the limit", async () => {
    await setCounter("day", day, env.EMAIL_DAILY_BUDGET);
    expect(await claimEmailSlot("non_critical")).toBe(false);
  });
});
