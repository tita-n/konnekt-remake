import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSupportCase, listSupportCases, updateSupportCase } from "@/lib/services/support";

const db = new PrismaClient();
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const email = `support-${suffix}@example.com`;
const otherEmail = `other-${suffix}@example.com`;
let actorId = "";
let universityId = "";
const caseIds: string[] = [];

beforeAll(async () => {
  const university = await db.university.create({
    data: {
      name: `Support Test ${suffix}`,
      shortName: "ST",
      slug: `support-test-${suffix}`,
      studentEmailDomains: ["support.test"],
      matricPattern: "^\\d{2}/\\d{4}/\\d{3}$",
    },
  });
  universityId = university.id;
  const actor = await db.user.create({
    data: {
      universityId,
      email,
      username: `support_${suffix.replace(/[^a-z0-9_]/g, "_")}`.slice(0, 24),
      passwordHash: "not-a-real-hash",
      fullName: "Support Test Actor",
    },
  });
  actorId = actor.id;
});

afterAll(async () => {
  await db.supportCase.deleteMany({ where: { id: { in: caseIds } } });
  await db.$disconnect();
});

describe("support cases", () => {
  it("stores a case, scopes it to its university, and audits a status change", async () => {
    const created = await createSupportCase({
      userId: actorId,
      universityId,
      email,
      category: "account",
      description: "I cannot sign in after resetting my password.",
    });
    caseIds.push(created.id);

    const scoped = await listSupportCases({ universityId });
    expect(scoped.map((row) => row.id)).toContain(created.id);

    await updateSupportCase({
      actorId,
      universityId,
      caseId: created.id,
      status: "IN_PROGRESS",
      notes: "Asked for the error text.",
    });
    const updated = await db.supportCase.findUniqueOrThrow({ where: { id: created.id } });
    expect(updated.status).toBe("IN_PROGRESS");
    expect(updated.internalNotes).toBe("Asked for the error text.");

    const audit = await db.auditLog.findFirst({
      where: { action: "support.status", targetId: created.id },
    });
    expect(audit?.metadata).toMatchObject({ from: "OPEN", to: "IN_PROGRESS" });
  });

  it("does not leak another campus's cases into a scoped list", async () => {
    const created = await createSupportCase({
      universityId,
      email: otherEmail,
      category: "technical",
      description: "The events page is blank on my phone.",
    });
    caseIds.push(created.id);
    const scoped = await listSupportCases({ universityId });
    expect(scoped.every((row) => row.universityId === universityId)).toBe(true);
    expect(scoped.some((row) => row.email === otherEmail)).toBe(true);
  });
});
