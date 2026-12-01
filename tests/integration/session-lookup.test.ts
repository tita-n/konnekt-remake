import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { loadSessionByToken, sessionMayUseApp } from "@/lib/auth/session";
import { sha256 } from "@/lib/crypto";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityA: { id: string };
let universityB: { id: string };
let userId: string;

async function makeSession(token: string, expiresAt: Date, revokedAt: Date | null = null) {
  return platformDb.session.create({
    data: {
      userId,
      universityId: universityA.id,
      tokenHash: sha256(token),
      expiresAt,
      revokedAt,
    },
  });
}

beforeAll(async () => {
  universityA = await platformDb.university.create({
    data: {
      name: `Session A ${suffix}`,
      shortName: "SES-A",
      slug: `session-a-${suffix}`,
      status: "ACTIVE",
      labels: {},
    },
    select: { id: true },
  });
  universityB = await platformDb.university.create({
    data: {
      name: `Session B ${suffix}`,
      shortName: "SES-B",
      slug: `session-b-${suffix}`,
      status: "ACTIVE",
      labels: {},
    },
    select: { id: true },
  });
  const user = await platformDb.user.create({
    data: {
      universityId: universityA.id,
      email: `session-${suffix}@example.edu.ng`,
      username: `session${suffix}`.slice(0, 20),
      fullName: "Session Student",
      passwordHash: "not-a-real-hash",
      status: "VERIFIED",
      emailVerified: true,
      verifiedAt: new Date(),
    },
    select: { id: true },
  });
  userId = user.id;
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("session lookup", () => {
  it("returns the user for a live token and touches only Session and User by token hash", async () => {
    const token = `live-${suffix}`;
    await makeSession(token, new Date(Date.now() + 60_000));
    const found = await loadSessionByToken(token);
    expect(found?.user.id).toBe(userId);
    expect(sessionMayUseApp(found!.user)).toBe(true);

    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/lib/auth/session.ts", "utf8");
    const statement = source.slice(source.indexOf("SELECT s.id"), source.indexOf("LIMIT 1`"));
    expect(statement).toContain('FROM "Session" s');
    expect(statement).toContain('JOIN "User" u');
    expect(statement).toContain('s."tokenHash" = ${sha256(token)}');
    expect(statement).toContain('s."universityId" = u."universityId"');
    // The validating predicate is the token hash on Session only; the joined
    // user/university/department fields are the viewer's own profile, never
    // another account or tenant's content.
    expect(statement).not.toMatch(/FROM "(Post|Comment|Community|Event|Message|Draft|Report)"/);
    expect(statement).not.toContain("s.\"userId\" =");
    expect(statement.match(/WHERE s\./g)?.length).toBe(1);
  });

  it("rejects a revoked token", async () => {
    const token = `revoked-${suffix}`;
    await makeSession(token, new Date(Date.now() + 60_000), new Date());
    expect(await loadSessionByToken(token)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const token = `expired-${suffix}`;
    await makeSession(token, new Date(Date.now() - 1_000));
    expect(await loadSessionByToken(token)).toBeNull();
  });

  it("rejects a session whose tenant no longer matches the user's tenant", async () => {
    const token = `wrong-tenant-${suffix}`;
    await platformDb.session.create({
      data: {
        userId,
        universityId: universityB.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    expect(await loadSessionByToken(token)).toBeNull();
  });

  it("keeps a suspended session readable for the suspended screen but blocks app use", async () => {
    const token = `suspended-${suffix}`;
    await makeSession(token, new Date(Date.now() + 60_000));
    await platformDb.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
    const found = await loadSessionByToken(token);
    expect(found?.user.status).toBe("SUSPENDED");
    expect(sessionMayUseApp(found!.user)).toBe(false);
  });
});
