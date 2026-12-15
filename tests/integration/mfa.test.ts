import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  beginMfaEnrolment,
  confirmMfaEnrolment,
  getMfaState,
  verifyMfa,
} from "@/lib/services/mfa";
import { totpAt } from "@/lib/auth/totp";

const db = new PrismaClient();
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
let universityId = "";
const userIds: string[] = [];

async function makeUser(label: string) {
  const user = await db.user.create({
    data: {
      universityId,
      email: `mfa-${label}-${suffix}@mfa.test`,
      username: `mfa_${label}_${suffix.replace(/[^a-z0-9_]/g, "_")}`.slice(0, 24),
      passwordHash: "not-a-real-hash",
      fullName: `MFA ${label}`,
      status: "VERIFIED",
    },
  });
  userIds.push(user.id);
  return user;
}

async function enrol(user: { id: string; email: string }) {
  const start = await beginMfaEnrolment({ userId: user.id, email: user.email });
  const code = totpAt(start.secret);
  const confirmed = await confirmMfaEnrolment({ userId: user.id, code });
  if (!confirmed.ok) throw new Error("enrolment failed");
  return { secret: start.secret, codes: confirmed.recoveryCodes };
}

beforeAll(async () => {
  const university = await db.university.create({
    data: {
      name: `MFA Test ${suffix}`,
      shortName: "MT",
      slug: `mfa-test-${suffix}`,
      studentEmailDomains: ["mfa.test"],
    },
  });
  universityId = university.id;
});

afterAll(async () => {
  // Audit rows are append-only by trigger, so the fixture users stay as
  // evidence; CI runs each suite against a fresh database.
  await db.$disconnect();
});

describe("admin MFA enrolment and verification", () => {
  it("resumes a pending secret instead of rotating it on every page load", async () => {
    const user = await makeUser("resume");
    const first = await beginMfaEnrolment({ userId: user.id, email: user.email });
    const second = await beginMfaEnrolment({ userId: user.id, email: user.email });
    expect(second.secret).toBe(first.secret);
    expect((await getMfaState(user.id)).confirmed).toBe(false);
    // An unconfirmed secret cannot be used to pass a check.
    expect(await verifyMfa({ userId: user.id, code: totpAt(first.secret) })).toMatchObject({
      ok: false,
      reason: "unconfirmed",
    });
  });

  it("confirms with a valid code, stores only hashes and audits the enrolment", async () => {
    const user = await makeUser("enrol");
    const start = await beginMfaEnrolment({ userId: user.id, email: user.email });
    const wrong = await confirmMfaEnrolment({ userId: user.id, code: "000000" });
    expect(wrong).toMatchObject({ ok: false, reason: "invalid" });

    const confirmed = await confirmMfaEnrolment({ userId: user.id, code: totpAt(start.secret) });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(confirmed.recoveryCodes).toHaveLength(10);
    expect(new Set(confirmed.recoveryCodes).size).toBe(10);

    const rows = await db.mfaRecoveryCode.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row.codeHash).not.toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(confirmed.recoveryCodes).not.toContain(row.codeHash);
    }
    const stored = await db.adminMfa.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stored.secret).not.toBe(start.secret);
    expect(stored.secret.startsWith("v1.")).toBe(true);

    const state = await getMfaState(user.id);
    expect(state).toMatchObject({ enrolled: true, confirmed: true, recoveryCodesLeft: 10 });
    const audit = await db.auditLog.findFirst({
      where: { actorId: user.id, action: "mfa.enrolled" },
    });
    expect(audit?.metadata).toMatchObject({ recoveryCodes: 10, method: "totp" });
  });

  it("accepts TOTP and consumes a recovery code exactly once", async () => {
    const user = await makeUser("verify");
    const { secret, codes } = await enrol(user);
    expect(await verifyMfa({ userId: user.id, code: totpAt(secret) })).toEqual({ ok: true, method: "totp" });

    const recovery = codes[0]!.toLowerCase().replace("-", " ");
    expect(await verifyMfa({ userId: user.id, code: recovery })).toEqual({ ok: true, method: "recovery" });
    // Replay of the same recovery code fails; concurrent use is covered by the
    // conditional update (only one can flip usedAt from null).
    expect(await verifyMfa({ userId: user.id, code: codes[0]! })).toMatchObject({ ok: false, reason: "invalid" });
    expect((await getMfaState(user.id)).recoveryCodesLeft).toBe(9);
  });

  it("does not accept another administrator's recovery code or a stale TOTP", async () => {
    const firstUser = await makeUser("owner");
    const secondUser = await makeUser("other");
    const first = await enrol(firstUser);
    const second = await enrol(secondUser);

    expect(await verifyMfa({ userId: secondUser.id, code: first.codes[0]! })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(
      await verifyMfa({ userId: firstUser.id, code: totpAt(first.secret, Date.now() - 5 * 60_000) }),
    ).toMatchObject({ ok: false, reason: "invalid" });
    expect(await verifyMfa({ userId: firstUser.id, code: totpAt(second.secret) })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });
});
