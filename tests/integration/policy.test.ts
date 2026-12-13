import { PrismaClient } from "@prisma/client";
import { beforeAll, describe, expect, it } from "vitest";
import { acceptCurrentPolicy } from "@/lib/services/policy";

const db = new PrismaClient();
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
let universityId = "";
let userId = "";

beforeAll(async () => {
  const university = await db.university.create({
    data: {
      name: `Policy Test ${suffix}`,
      shortName: "PT",
      slug: `policy-test-${suffix}`,
      studentEmailDomains: ["policy.test"],
      matricPattern: "^\\d{2}/\\d{4}/\\d{3}$",
      policyVersion: "2026-12-10",
    },
  });
  universityId = university.id;
  const user = await db.user.create({
    data: {
      universityId,
      email: `policy-${suffix}@example.com`,
      username: `policy_${suffix.replace(/[^a-z0-9_]/g, "_")}`.slice(0, 24),
      passwordHash: "not-a-real-hash",
      fullName: "Policy Test Student",
      status: "VERIFIED",
      consentPolicyVersion: "2026-01-01",
    },
  });
  userId = user.id;
});

describe("policy re-acceptance", () => {
  it("records the current version from the database, not from the caller", async () => {
    const result = await acceptCurrentPolicy({ userId, universityId });
    expect(result).toEqual({ ok: true, version: "2026-12-10" });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.consentPolicyVersion).toBe("2026-12-10");
    expect(user.consentAcceptedAt).not.toBeNull();
  });

  it("writes one audit row with only the old and new version", async () => {
    const row = await db.auditLog.findFirst({
      where: { action: "user.policy_accepted", targetId: userId },
      orderBy: { createdAt: "desc" },
    });
    expect(row).not.toBeNull();
    expect(row?.universityId).toBe(universityId);
    expect(row?.metadata).toMatchObject({ from: "2026-01-01", to: "2026-12-10" });
  });

  it("refuses a user from another campus", async () => {
    const other = await acceptCurrentPolicy({ userId, universityId: "not-this-campus" });
    expect(other.ok).toBe(false);
  });
});
