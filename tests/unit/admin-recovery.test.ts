import { describe, expect, it, vi } from "vitest";
import { assertRecoveryEnvironment, recoverPlatformAdmin } from "../../scripts/admin-recovery";

const baseEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DEPLOY_ENVIRONMENT: "staging",
  DATABASE_URL: "postgresql://example/staging",
  ADMIN_RECOVERY_EMAIL: "admin@example.com",
  ADMIN_RECOVERY_REASON: "locked out",
  ADMIN_RECOVERY_CONFIRM: "REINSTATE PLATFORM ADMIN",
};

function fakeDb(input: { status?: string; existingRole?: boolean; hasMfa?: boolean } = {}) {
  const writes: string[] = [];
  const tx = {
    user: {
      update: vi.fn(async () => {
        writes.push("user.update");
        return {};
      }),
    },
    roleAssignment: {
      create: vi.fn(async () => {
        writes.push("role.create");
        return {};
      }),
    },
    session: {
      updateMany: vi.fn(async () => {
        writes.push("session.revoke");
        return { count: 1 };
      }),
    },
    adminMfa: {
      deleteMany: vi.fn(async () => {
        writes.push("mfa.delete");
        return { count: input.hasMfa ? 1 : 0 };
      }),
    },
    mfaRecoveryCode: {
      deleteMany: vi.fn(async () => {
        writes.push("mfa.codes.delete");
        return { count: 1 };
      }),
    },
    auditLog: {
      create: vi.fn(async () => {
        writes.push("audit.create");
        return {};
      }),
    },
  };
  const db = {
    user: {
      findUnique: vi.fn(async () => ({
        id: "user_1",
        universityId: "uni_1",
        status: input.status ?? "VERIFIED",
      })),
    },
    roleAssignment: {
      findFirst: vi.fn(async () => (input.existingRole === false ? null : { id: "role_1" })),
    },
    adminMfa: {
      findUnique: vi.fn(async () => (input.hasMfa ? { userId: "user_1" } : null)),
    },
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<void>) => callback(tx)),
  };
  return { db, tx, writes };
}

describe("guarded admin recovery", () => {
  it("refuses production markers and a missing/wrong confirmation", () => {
    expect(() => assertRecoveryEnvironment({ ...baseEnv, APP_ENV: "production" })).toThrow(/production/i);
    expect(() => assertRecoveryEnvironment({ ...baseEnv, ADMIN_RECOVERY_CONFIRM: "yes" })).toThrow(/exactly/i);
    expect(() => assertRecoveryEnvironment({ ...baseEnv, DEPLOY_ENVIRONMENT: "production" })).toThrow(/staging/i);
    expect(() => assertRecoveryEnvironment(baseEnv)).not.toThrow();
  });

  it("is idempotent when the admin is active and already has the platform role", async () => {
    const { db, writes } = fakeDb();
    const result = await recoverPlatformAdmin(db as never, { email: "admin@example.com", reason: "check" });
    expect(result.changed).toBe(false);
    expect(writes).toEqual([]);
  });

  it("restores a suspended admin and the missing platform role in one audited transaction", async () => {
    const { db, writes } = fakeDb({ status: "SUSPENDED", existingRole: false });
    const result = await recoverPlatformAdmin(db as never, { email: "admin@example.com", reason: "locked out" });
    expect(result).toMatchObject({ changed: true, status: "VERIFIED", hadRole: false });
    expect(writes).toEqual(["user.update", "role.create", "session.revoke", "audit.create"]);
  });

  it("resets MFA only when asked, revoking sessions and auditing the reset", async () => {
    const { db, writes } = fakeDb({ hasMfa: true });
    const result = await recoverPlatformAdmin(db as never, {
      email: "admin@example.com",
      reason: "lost device",
      resetMfa: true,
    });
    expect(result).toMatchObject({ changed: true, resetMfa: true });
    expect(writes).toEqual([
      "mfa.delete",
      "mfa.codes.delete",
      "session.revoke",
      "audit.create",
      "audit.create",
    ]);
  });

  it("never creates an account for an unknown email", async () => {
    const { db } = fakeDb();
    (db.user as unknown as { findUnique: unknown }).findUnique = vi.fn(async () => null);
    await expect(recoverPlatformAdmin(db as never, { email: "nobody@example.com", reason: "x" })).rejects.toThrow(/never creates/i);
  });
});
