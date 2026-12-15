import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rateLimitSuccess: true }));

vi.mock("@/lib/security/rate-limit", () => ({
  rateLimit: vi.fn(async () => ({
    success: state.rateLimitSuccess,
    remaining: state.rateLimitSuccess ? 1 : 0,
    resetSeconds: 60,
  })),
}));
vi.mock("@/lib/db/platform", () => ({
  platformDb: { university: { findMany: vi.fn(async () => []) } },
}));
vi.mock("@/lib/db/tenant", () => ({ tenantDb: vi.fn() }));
vi.mock("@/lib/services/account-purge", () => ({
  purgeDueAccounts: vi.fn(async () => ({ purged: 0 })),
}));
vi.mock("@/lib/services/retention", () => ({
  sweepRetention: vi.fn(async () => ({
    expiredSessions: 0,
    consumedEmailCodes: 0,
    expiredSignupDrafts: 0,
    supportCases: 0,
    total: 0,
  })),
}));

import { GET, POST } from "@/app/api/cron/account-purge/route";

function request(headers: Record<string, string> = {}) {
  return new NextRequest("https://konnekt.test/api/cron/account-purge", { headers });
}

describe("account purge cron route", () => {
  beforeEach(() => {
    state.rateLimitSuccess = true;
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ACCOUNT_PURGE_SECRET", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails closed when the secret is missing in production", async () => {
    const response = await POST(request({ authorization: "Bearer anything" }));
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Not authorised." });
  });

  it("rejects a wrong bearer secret and a wrong query secret", async () => {
    vi.stubEnv("ACCOUNT_PURGE_SECRET", "the-real-secret");
    expect((await GET(request({ authorization: "Bearer wrong" }))).status).toBe(401);
    expect((await GET(request())).status).toBe(401);
  });

  it("rate-limits before it reads the secret, so a flood cannot reach the database", async () => {
    state.rateLimitSuccess = false;
    const response = await POST(request({ authorization: "Bearer anything" }));
    expect(response.status).toBe(429);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("accepts the bearer secret and reports the purge count", async () => {
    vi.stubEnv("ACCOUNT_PURGE_SECRET", "the-real-secret");
    const response = await POST(request({ authorization: "Bearer the-real-secret" }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      purged: 0,
      retention: {
        expiredSessions: 0,
        consumedEmailCodes: 0,
        expiredSignupDrafts: 0,
        supportCases: 0,
        total: 0,
      },
    });
  });
});
