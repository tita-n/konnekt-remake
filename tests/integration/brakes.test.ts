import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveWriteBlock } from "@/lib/domain/brakes";
import {
  getBrakeFlags,
  getPlatformState,
  getSignupCapacity,
  invalidateBrakeCache,
  setPlatformControls,
  setUniversityControls,
} from "@/lib/services/brakes";

const db = new PrismaClient();
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
let universityId = "";
let actorId = "";

beforeAll(async () => {
  const university = await db.university.create({
    data: {
      name: `Brakes Test ${suffix}`,
      shortName: "BT",
      slug: `brakes-test-${suffix}`,
      studentEmailDomains: ["brakes.test"],
      matricPattern: "^\\d{2}/\\d{4}/\\d{3}$",
    },
  });
  universityId = university.id;
  const actor = await db.user.create({
    data: {
      universityId,
      email: `brakes-${suffix}@brakes.test`,
      username: `brakes_${suffix.replace(/[^a-z0-9_]/g, "_")}`.slice(0, 24),
      passwordHash: "not-a-real-hash",
      fullName: "Brakes Test Actor",
      status: "VERIFIED",
    },
  });
  actorId = actor.id;
});

afterAll(async () => {
  // AuditLog is append-only by database trigger, so the test actor, university
  // and audit rows stay as evidence. CI uses a fresh database per run.
  await db.platformControl.deleteMany({ where: { id: "global" } });
  invalidateBrakeCache();
  await db.$disconnect();
});

describe("brake enforcement and audit", () => {
  it("turns a global switch off, blocks the write and audits the reason", async () => {
    await setPlatformControls({
      actorId,
      readOnly: false,
      features: { posting: false },
      bannerMessage: "Posting paused",
      bannerSeverity: "WARNING",
      reason: "abuse wave",
    });
    invalidateBrakeCache();
    const state = await getPlatformState();
    expect(state.features.posting).toBe(false);
    expect(state.bannerMessage).toBe("Posting paused");
    expect(resolveWriteBlock("post", await getBrakeFlags(universityId))?.code).toBe("feature_off");
    expect(resolveWriteBlock("comment", await getBrakeFlags(universityId))).toBeNull();

    const audit = await db.auditLog.findFirst({ where: { action: "platform.controls", actorId } });
    expect(audit?.metadata).toMatchObject({ reason: "abuse wave", disabled: ["posting"] });
  });

  it("blocks all writes in read-only mode but keeps auth and export", async () => {
    await setPlatformControls({
      actorId,
      readOnly: true,
      features: {},
      bannerMessage: null,
      bannerSeverity: "INFO",
      reason: "maintenance window",
    });
    invalidateBrakeCache();
    const flags = await getBrakeFlags(universityId);
    expect(resolveWriteBlock("message", flags)?.code).toBe("read_only");
    expect(resolveWriteBlock("auth", flags)).toBeNull();
    expect(resolveWriteBlock("export", flags)).toBeNull();
  });

  it("applies the university cap and switches with an audit entry", async () => {
    await setPlatformControls({
      actorId,
      readOnly: false,
      features: {},
      bannerMessage: null,
      bannerSeverity: "INFO",
      reason: "end of test",
    });
    await setUniversityControls({
      actorId,
      universityId,
      features: { messaging: false },
      signupCap: 7,
      dailySignupCap: 3,
      reason: "pilot cap",
    });
    invalidateBrakeCache();
    const university = await db.university.findUniqueOrThrow({ where: { id: universityId } });
    expect(university.signupCap).toBe(7);
    expect(university.dailySignupCap).toBe(3);
    expect(resolveWriteBlock("message", await getBrakeFlags(universityId))?.feature).toBe("messaging");

    const audit = await db.auditLog.findFirst({ where: { action: "university.brakes", universityId } });
    expect(audit?.metadata).toMatchObject({
      signupCap: 7,
      dailySignupCap: 3,
      reason: "pilot cap",
      disabled: ["messaging"],
    });

    const capacity = await getSignupCapacity(universityId);
    expect(capacity).toMatchObject({ verifiedOrPending: 1, cap: 7, reached: false, dailyCap: 3, dailyReached: false });
  });

  it("refuses a change without a reason", async () => {
    await expect(
      setUniversityControls({ actorId, universityId, features: {}, signupCap: 10, dailySignupCap: 3, reason: "" }),
    ).rejects.toThrow(/reason/i);
  });
});
