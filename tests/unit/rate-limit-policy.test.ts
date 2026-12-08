import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {
    NODE_ENV: "test",
    RATE_LIMIT_MULTIPLIER: 1,
  } as Record<string, unknown>,
}));

vi.mock("@/lib/env", () => ({
  env: mocks.env,
  isProduction: false,
  isTest: true,
  hasCloudinary: false,
  hasRedis: false,
  hasResend: false,
}));

import {
  MEMORY_ONLY_POLICIES,
  POLICIES,
  POLICY_KINDS,
  __resetMemoryRateLimits,
  rateLimit,
  type PolicyName,
} from "@/lib/security/rate-limit";

beforeEach(() => {
  mocks.env.RATE_LIMIT_MULTIPLIER = 1;
  __resetMemoryRateLimits();
});

describe("content rate limits", () => {
  it("uses generous hourly and daily windows for posts, comments and reposts", () => {
    expect(POLICIES.postCreate).toEqual({ limit: 20, windowSeconds: 3600 });
    expect(POLICIES.postCreateDaily).toEqual({ limit: 100, windowSeconds: 86400 });
    expect(POLICIES.commentCreate).toEqual({ limit: 10, windowSeconds: 60 });
    expect(POLICIES.commentCreateHourly).toEqual({ limit: 120, windowSeconds: 3600 });
    expect(POLICIES.commentCreateDaily).toEqual({ limit: 500, windowSeconds: 86400 });
    expect(POLICIES.repost).toEqual({ limit: 60, windowSeconds: 3600 });
  });

  it("keeps the stricter first-day post budget", () => {
    expect(POLICIES.postCreateYoung).toEqual({ limit: 5, windowSeconds: 3600 });
    expect(POLICIES.postCreateDailyYoung).toEqual({ limit: 20, windowSeconds: 86400 });
  });

  it("multiplies staff content budgets without touching auth limits", async () => {
    for (let index = 0; index < 60; index += 1) {
      expect((await rateLimit("postCreate", "staff-1", { multiplier: 3 })).success).toBe(true);
    }
    expect((await rateLimit("postCreate", "staff-1", { multiplier: 3 })).success).toBe(false);
    expect(POLICIES.login).toEqual({ limit: 10, windowSeconds: 600 });
  });

  it("honours the deployment multiplier in the allowed range", async () => {
    mocks.env.RATE_LIMIT_MULTIPLIER = 5;
    for (let index = 0; index < 100; index += 1) {
      expect((await rateLimit("postCreate", "beta-1")).success).toBe(true);
    }
    expect((await rateLimit("postCreate", "beta-1")).success).toBe(false);
  });
});

describe("rate limit policy kinds", () => {
  const names = Object.keys(POLICIES) as PolicyName[];

  it("classifies every policy as read or write", () => {
    for (const name of names) {
      expect("read,write").toContain(POLICY_KINDS[name]);
    }
  });

  // A GET handler or page loader that calls a Redis-backed policy returns 500
  // when the store is unreachable, which is exactly what the UI audit relay
  // saw for /people. Read policies must stay in the per-instance layer.
  it("keeps every read policy out of Redis", () => {
    const redisBackedReads = names.filter((name) => POLICY_KINDS[name] === "read" && !MEMORY_ONLY_POLICIES.has(name));
    expect(redisBackedReads).toEqual([]);
  });

  it("covers the phase 4 read surfaces", () => {
    expect(POLICIES.peopleDiscovery).toEqual({ limit: 600, windowSeconds: 60 });
    expect(POLICY_KINDS.peopleDiscovery).toBe("read");
    expect(POLICY_KINDS.inboxSync).toBe("read");
    expect(POLICY_KINDS.usernameCheck).toBe("read");
    expect(POLICY_KINDS.mentionSearch).toBe("read");
    expect(POLICY_KINDS.communityNameCheck).toBe("read");
    for (const name of ["peopleDiscovery", "inboxSync"] as const) {
      expect(MEMORY_ONLY_POLICIES.has(name)).toBe(true);
    }
  });

  it("leaves writes, auth and expensive exports Redis-backed", () => {
    for (const name of ["login", "signup", "upload", "dataExport", "eventCsvExport", "realtimeToken"] as const) {
      expect(POLICY_KINDS[name]).toBe("write");
      expect(MEMORY_ONLY_POLICIES.has(name)).toBe(false);
    }
  });
});
