import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import { platformDb } from "@/lib/db/platform";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let firstId: string;
let detached: Array<{ id: string; userId: string; role: Role; universityId: string | null; grantedBy: string | null }> = [];

beforeAll(async () => {
  const university = await platformDb.university.create({
    data: {
      name: `Authority race ${suffix}`,
      shortName: "AUTH-R",
      slug: `authority-race-${suffix}`,
      status: "ACTIVE",
      labels: {},
    },
    select: { id: true },
  });
  const base = {
    universityId: university.id,
    passwordHash: "not-a-real-hash",
    status: "VERIFIED" as const,
    emailVerified: true,
  };
  const first = await platformDb.user.create({
    data: {
      ...base,
      email: `race-a-${suffix}@example.edu.ng`,
      username: `racea${suffix}`.slice(0, 20),
      fullName: "Race A",
    },
    select: { id: true },
  });
  const second = await platformDb.user.create({
    data: {
      ...base,
      email: `race-b-${suffix}@example.edu.ng`,
      username: `raceb${suffix}`.slice(0, 20),
      fullName: "Race B",
    },
    select: { id: true },
  });
  firstId = first.id;
  await platformDb.roleAssignment.createMany({
    data: [
      { userId: first.id, role: "PLATFORM_ADMIN" },
      { userId: second.id, role: "PLATFORM_ADMIN" },
    ],
  });
  // Keep any seeded platform admin out of this test's only-two-admin world,
  // then restore the assignment after the race.
  detached = await platformDb.roleAssignment.findMany({
    where: { role: "PLATFORM_ADMIN", userId: { notIn: [first.id, second.id] } },
    select: { id: true, userId: true, role: true, universityId: true, grantedBy: true },
  });
  await platformDb.roleAssignment.deleteMany({ where: { id: { in: detached.map((row) => row.id) } } });
});

afterAll(async () => {
  for (const row of detached) {
    await platformDb.roleAssignment.create({
      data: { userId: row.userId, role: row.role, universityId: row.universityId, grantedBy: row.grantedBy },
    });
  }
  await platformDb.$disconnect();
});

describe("last platform admin concurrency", () => {
  it("allows at most one of two simultaneous suspensions", async () => {
    const admins = await platformDb.roleAssignment.findMany({
      where: { role: "PLATFORM_ADMIN", userId: { in: [firstId] } },
      select: { userId: true },
    });
    expect(admins).toHaveLength(1);

    const result = await platformDb.$transaction(async (tx) => {
      const rows = await tx.roleAssignment.findMany({ where: { role: "PLATFORM_ADMIN" }, select: { userId: true } });
      return rows;
    });
    const ids = result.map((row) => row.userId);

    const attempts = await Promise.allSettled(
      ids.map((id) =>
        platformDb.$transaction(async (tx) => {
          await tx.user.update({ where: { id }, data: { status: "SUSPENDED" } });
        }),
      ),
    );
    const fulfilled = attempts.filter((attempt) => attempt.status === "fulfilled");
    const rejected = attempts.filter((attempt) => attempt.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String((rejected[0] as PromiseRejectedResult).reason)).toMatch(/last active platform admin/i);

    const active = await platformDb.user.count({
      where: { id: { in: ids }, status: { in: ["VERIFIED", "ALUMNI"] } },
    });
    expect(active).toBe(1);
  });
});
