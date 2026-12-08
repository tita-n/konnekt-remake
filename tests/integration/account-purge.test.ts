import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { purgeAccount, purgeDueAccounts } from "@/lib/services/account-purge";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const HOUR = 60 * 60 * 1000;

let universityId: string;
let departmentId: string;
let dueId: string;
let futureId: string;
let cancelledId: string;

async function makeUser(name: string, status: "DELETED_PENDING" | "VERIFIED", purgeAfter: Date | null, deletedRequestedAt: Date | null) {
  return platformDb.user.create({
    data: {
      universityId,
      email: `${name}-${suffix}@purge-${suffix}.edu.ng`,
      username: `${name}${suffix}`.slice(0, 20),
      passwordHash: `hash-${name}`,
      fullName: `${name} Person`,
      status,
      emailVerified: true,
      photoUrl: `https://media.example/${name}.jpg`,
      bio: "Visible biography",
      matricNumber: `PUR/2026/${name}`,
      matricNormalized: `pur/2026/${name}`,
      departmentNodeId: departmentId,
      level: 300,
      interests: ["robotics"],
      discoverable: true,
      followerCount: 12,
      followingCount: 34,
      consentPolicyVersion: "2026-01-01",
      consentAcceptedAt: new Date(),
      deletedRequestedAt,
      purgeAfter,
    },
    select: { id: true },
  });
}

beforeAll(async () => {
  const university = await platformDb.university.create({
    data: {
      name: `Purge ${suffix}`,
      shortName: "PRG",
      slug: `purge-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^PUR/\\d{4}/\\d{3}$",
      studentEmailDomains: [`purge-${suffix}.edu.ng`],
      labels: {},
      timezone: "Africa/Lagos",
    },
    select: { id: true },
  });
  universityId = university.id;
  const department = await platformDb.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Computing",
      slug: `comp-${suffix}`,
      path: "",
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  departmentId = department.id;

  dueId = (
    await makeUser("due", "DELETED_PENDING", new Date(Date.now() - HOUR), new Date(Date.now() - 31 * 24 * HOUR))
  ).id;
  futureId = (
    await makeUser("future", "DELETED_PENDING", new Date(Date.now() + 24 * HOUR), new Date())
  ).id;
  cancelledId = (await makeUser("cancelled", "VERIFIED", null, null)).id;

  const db = tenantDb(universityId);
  await db.session.create({
    data: { userId: dueId, tokenHash: `session-${suffix}`, expiresAt: new Date(Date.now() + HOUR) },
  });
  await db.draft.create({
    data: { universityId, userId: dueId, clientDraftId: `draft-${suffix}`, payload: { body: "Unsent private thought" } },
  });
  await db.post.create({
    data: {
      universityId,
      authorId: dueId,
      body: "A public post that stays",
      audiencePath: ["PUBLIC"],
      audienceLevels: [],
      audienceKind: "PUBLIC",
    },
  });
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("account purge", () => {
  it("erases personal data but keeps the tombstone and authored content", async () => {
    const db = tenantDb(universityId);
    const result = await purgeDueAccounts(db, { now: new Date() });
    expect(result.purged).toBe(1);

    const user = await platformDb.user.findUniqueOrThrow({ where: { id: dueId } });
    expect(user.status).toBe("DELETED_PENDING");
    expect(user.email).toBe(`purged+${dueId}@deleted.invalid`);
    expect(user.username).toBe(`deleted_${dueId}`.slice(0, 32));
    expect(user.passwordHash).toBe(`purged-${dueId}`);
    expect(user.fullName).toBe("Deleted account");
    expect(user.photoUrl).toBeNull();
    expect(user.bio).toBeNull();
    expect(user.matricNumber).toBeNull();
    expect(user.departmentNodeId).toBeNull();
    expect(user.level).toBeNull();
    expect(user.interests).toEqual([]);
    expect(user.discoverable).toBe(false);
    expect(user.followerCount).toBe(0);
    expect(user.purgeAfter).toBeNull();
    expect(await db.session.count({ where: { userId: dueId } })).toBe(0);
    expect(await db.draft.count({ where: { userId: dueId } })).toBe(0);
    expect(await db.post.count({ where: { authorId: dueId } })).toBe(1);
  });

  it("does not touch accounts still inside the grace period", async () => {
    const future = await platformDb.user.findUniqueOrThrow({ where: { id: futureId } });
    expect(future.email).toBe(`future-${suffix}@purge-${suffix}.edu.ng`);
    expect(future.purgeAfter).not.toBeNull();
    const cancelled = await platformDb.user.findUniqueOrThrow({ where: { id: cancelledId } });
    expect(cancelled.email).toBe(`cancelled-${suffix}@purge-${suffix}.edu.ng`);
  });

  it("is idempotent", async () => {
    const result = await purgeDueAccounts(tenantDb(universityId), { now: new Date() });
    expect(result.purged).toBe(0);
    expect(await purgeAccount(tenantDb(universityId), dueId)).toBe(false);
  });
});
