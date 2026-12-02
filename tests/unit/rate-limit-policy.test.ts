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

import { POLICIES, __resetMemoryRateLimits, rateLimit } from "@/lib/security/rate-limit";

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
