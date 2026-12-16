import { platformDb } from "@/lib/db/platform";
import { sweepRetention } from "@/lib/services/retention";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let universityId = "";
let userId = "";
let expiredSessionId = "";
let liveSessionId = "";
let oldConsumedCodeId = "";
let freshConsumedCodeId = "";
let staleUnusedCodeId = "";
let expiredDraftId = "";
let liveDraftId = "";
let oldClosedCaseId = "";
let oldResolvedCaseId = "";
let oldOpenCaseId = "";
let recentClosedCaseId = "";

beforeAll(async () => {
  const university = await platformDb.university.create({
    data: {
      name: `Retention ${suffix}`,
      shortName: "RET",
      slug: `retention-${suffix}`,
      studentEmailDomains: [`ret-${suffix}.test`],
    },
  });
  universityId = university.id;
  const user = await platformDb.user.create({
    data: {
      universityId,
      email: `retention-${suffix}@ret-${suffix}.test`,
      username: `ret_${suffix}`.slice(0, 20),
      passwordHash: "not-a-real-hash",
      fullName: "Retention Fixture",
      status: "VERIFIED",
    },
  });
  userId = user.id;

  expiredSessionId = (
    await platformDb.session.create({
      data: { userId, universityId, tokenHash: `expired-${suffix}`, expiresAt: new Date(Date.now() - HOUR) },
    })
  ).id;
  liveSessionId = (
    await platformDb.session.create({
      data: { userId, universityId, tokenHash: `live-${suffix}`, expiresAt: new Date(Date.now() + DAY) },
    })
  ).id;

  oldConsumedCodeId = (
    await platformDb.emailCode.create({
      data: {
        email: `old-${suffix}@ret.test`,
        purpose: "SIGNUP_EMAIL",
        codeHash: `h1-${suffix}`,
        expiresAt: new Date(Date.now() - 2 * HOUR),
        consumedAt: new Date(Date.now() - 2 * HOUR),
      },
    })
  ).id;
  freshConsumedCodeId = (
    await platformDb.emailCode.create({
      data: {
        email: `fresh-${suffix}@ret.test`,
        purpose: "SIGNUP_EMAIL",
        codeHash: `h2-${suffix}`,
        expiresAt: new Date(Date.now() + HOUR),
        consumedAt: new Date(Date.now() - 10 * 60 * 1000),
      },
    })
  ).id;
  staleUnusedCodeId = (
    await platformDb.emailCode.create({
      data: {
        email: `stale-${suffix}@ret.test`,
        purpose: "SIGNUP_EMAIL",
        codeHash: `h3-${suffix}`,
        expiresAt: new Date(Date.now() - 2 * DAY),
      },
    })
  ).id;

  expiredDraftId = (
    await platformDb.signupDraft.create({
      data: {
        tokenHash: `draft-old-${suffix}`,
        universityId,
        method: "ID_CARD",
        expiresAt: new Date(Date.now() - HOUR),
      },
    })
  ).id;
  liveDraftId = (
    await platformDb.signupDraft.create({
      data: {
        tokenHash: `draft-live-${suffix}`,
        universityId,
        method: "ID_CARD",
        expiresAt: new Date(Date.now() + DAY),
      },
    })
  ).id;

  const oldDate = new Date(Date.now() - 120 * DAY);
  oldClosedCaseId = (
    await platformDb.supportCase.create({
      data: {
        universityId,
        email: `case-${suffix}@ret.test`,
        category: "account",
        description: "old closed",
        status: "CLOSED",
        updatedAt: oldDate,
      },
    })
  ).id;
  oldResolvedCaseId = (
    await platformDb.supportCase.create({
      data: {
        universityId,
        email: `case-${suffix}@ret.test`,
        category: "account",
        description: "old resolved",
        status: "RESOLVED",
        updatedAt: oldDate,
      },
    })
  ).id;
  oldOpenCaseId = (
    await platformDb.supportCase.create({
      data: {
        universityId,
        email: `case-${suffix}@ret.test`,
        category: "safety",
        description: "old but still open",
        status: "OPEN",
        updatedAt: oldDate,
      },
    })
  ).id;
  recentClosedCaseId = (
    await platformDb.supportCase.create({
      data: {
        universityId,
        email: `case-${suffix}@ret.test`,
        category: "account",
        description: "closed last week",
        status: "CLOSED",
        updatedAt: new Date(Date.now() - 7 * DAY),
      },
    })
  ).id;
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("daily retention sweep", () => {
  it("removes exactly the expired rows and keeps live or open ones", async () => {
    const result = await sweepRetention(new Date());

    expect(result.expiredSessions).toBeGreaterThanOrEqual(1);
    expect(result.consumedEmailCodes).toBeGreaterThanOrEqual(2);
    expect(result.expiredSignupDrafts).toBeGreaterThanOrEqual(1);
    expect(result.supportCases).toBeGreaterThanOrEqual(2);

    // Gone
    expect(await platformDb.session.findUnique({ where: { id: expiredSessionId } })).toBeNull();
    expect(await platformDb.emailCode.findUnique({ where: { id: oldConsumedCodeId } })).toBeNull();
    expect(await platformDb.emailCode.findUnique({ where: { id: staleUnusedCodeId } })).toBeNull();
    expect(await platformDb.signupDraft.findUnique({ where: { id: expiredDraftId } })).toBeNull();
    expect(await platformDb.supportCase.findUnique({ where: { id: oldClosedCaseId } })).toBeNull();
    expect(await platformDb.supportCase.findUnique({ where: { id: oldResolvedCaseId } })).toBeNull();

    // Kept
    expect(await platformDb.session.findUnique({ where: { id: liveSessionId } })).not.toBeNull();
    expect(await platformDb.emailCode.findUnique({ where: { id: freshConsumedCodeId } })).not.toBeNull();
    expect(await platformDb.signupDraft.findUnique({ where: { id: liveDraftId } })).not.toBeNull();
    expect(await platformDb.supportCase.findUnique({ where: { id: oldOpenCaseId } })).not.toBeNull();
    expect(await platformDb.supportCase.findUnique({ where: { id: recentClosedCaseId } })).not.toBeNull();
  });

  it("is idempotent and writes one audit row only when it changed something", async () => {
    const before = await platformDb.auditLog.findMany({
      where: { action: "retention.swept" },
      orderBy: { createdAt: "asc" },
    });

    const second = await sweepRetention(new Date());
    // A second sweep in the same state finds nothing of ours to delete.
    expect(second.expiredSessions).toBe(0);
    expect(second.expiredSignupDrafts).toBe(0);
    expect(second.supportCases).toBe(0);

    const afterSecond = await platformDb.auditLog.findMany({
      where: { action: "retention.swept" },
      orderBy: { createdAt: "asc" },
    });
    expect(afterSecond.length).toBe(before.length);

    // At least one sweep audit row exists from the run that changed something.
    expect(before.length).toBeGreaterThanOrEqual(1);
    expect(before.at(-1)?.metadata).toMatchObject({ total: expect.any(Number) });
  });
});
