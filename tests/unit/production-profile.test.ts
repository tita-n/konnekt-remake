import { describe, expect, it } from "vitest";
import { productionProfileProblems } from "@/lib/production-profile";

const BASE: Record<string, string> = {
  NODE_ENV: "production",
  APP_URL: "https://getkonnekt.com",
  DATABASE_URL: "postgresql://user:pass@db.example/konnekt",
  DIRECT_URL: "postgresql://user:pass@db.example/konnekt",
  AUTH_SECRET: "0123456789abcdef0123456789abcdef01234567",
  EMAIL_FROM: "Konnekt <hello@getkonnekt.com>",
  RESEND_API_KEY: "re_test",
  CLOUDINARY_CLOUD_NAME: "konnekt",
  CLOUDINARY_API_KEY: "123456789012345",
  CLOUDINARY_API_SECRET: "secret",
  UPSTASH_REDIS_REST_URL: "https://redis.example",
  UPSTASH_REDIS_REST_TOKEN: "token",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  REALTIME_MODE: "ably",
  ABLY_API_KEY: "app.key:secret",
  NOTIFICATION_DISPATCH_SECRET: "0123456789abcdef0123456789abcdef",
  VAPID_PUBLIC_KEY: "B".repeat(87),
  VAPID_PRIVATE_KEY: "C".repeat(43),
  VAPID_SUBJECT: "mailto:hello@getkonnekt.com",
  SENTRY_DSN: "https://key@o123.ingest.sentry.io/1",
  NEXT_PUBLIC_SENTRY_DSN: "https://key@o123.ingest.sentry.io/1",
  SENTRY_ENVIRONMENT: "production",
  SENTRY_INGEST_HOST: "o123.ingest.sentry.io",
  SECURITY_CONTACT_EMAIL: "security@getkonnekt.com",
};

function problems(overrides: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = { ...BASE, ...overrides };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
  }
  return productionProfileProblems(env, { requireProductionHost: true, expectedHost: "getkonnekt.com" });
}

describe("production environment profile", () => {
  it("accepts a complete production environment", () => {
    expect(problems()).toEqual([]);
  });

  it("reports every missing variable by name and never by value", () => {
    const result = problems({ AUTH_SECRET: undefined, RESEND_API_KEY: undefined });
    expect(result.map((problem) => problem.name)).toEqual(["AUTH_SECRET", "RESEND_API_KEY"]);
    expect(JSON.stringify(result)).not.toContain("re_test");
  });

  it("requires the scheduler, push, Sentry and the security contact", () => {
    const result = problems({
      NOTIFICATION_DISPATCH_SECRET: undefined,
      VAPID_PUBLIC_KEY: undefined,
      SENTRY_DSN: undefined,
      SENTRY_INGEST_HOST: undefined,
      SECURITY_CONTACT_EMAIL: undefined,
    });
    expect(result.map((problem) => problem.name).sort()).toEqual(
      ["NOTIFICATION_DISPATCH_SECRET", "SENTRY_DSN", "SENTRY_INGEST_HOST", "SECURITY_CONTACT_EMAIL", "VAPID_PUBLIC_KEY"].sort(),
    );
  });

  it("refuses a staging host or a non-HTTPS APP_URL", () => {
    expect(problems({ APP_URL: "https://staging.getkonnekt.com" })).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "APP_URL" })]),
    );
    expect(problems({ APP_URL: "http://getkonnekt.com" })).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "APP_URL" })]),
    );
  });

  it("refuses every demo or bypass switch", () => {
    expect(problems({ TURNSTILE_BYPASS: "1" }).map((problem) => problem.name)).toContain("TURNSTILE_BYPASS");
    expect(problems({ PUSH_TEST_ALLOWED: "1" }).map((problem) => problem.name)).toContain("PUSH_TEST_ALLOWED");
    expect(problems({ ALLOW_DEMO_SEED: "1" }).map((problem) => problem.name)).toContain("ALLOW_DEMO_SEED");
    expect(problems({ SEED_PLATFORM_ADMIN_EMAIL: "admin@konnekt.ng" }).map((problem) => problem.name)).toContain(
      "SEED_PLATFORM_ADMIN_EMAIL",
    );
  });

  it("requires a bare Sentry ingest hostname, never a URL or wildcard", () => {
    for (const value of ["https://o123.ingest.sentry.io", "*.ingest.sentry.io", "o123.ingest.sentry.io/path"]) {
      expect(problems({ SENTRY_INGEST_HOST: value }).map((problem) => problem.name)).toContain("SENTRY_INGEST_HOST");
    }
  });

  it("validates VAPID, dispatch secret and Sentry environment shapes", () => {
    expect(problems({ VAPID_PUBLIC_KEY: "short" }).map((problem) => problem.name)).toContain("VAPID_PUBLIC_KEY");
    expect(problems({ VAPID_SUBJECT: "hello@getkonnekt.com" }).map((problem) => problem.name)).toContain("VAPID_SUBJECT");
    expect(problems({ NOTIFICATION_DISPATCH_SECRET: "short" }).map((problem) => problem.name)).toContain(
      "NOTIFICATION_DISPATCH_SECRET",
    );
    expect(problems({ SENTRY_ENVIRONMENT: "staging" }).map((problem) => problem.name)).toContain("SENTRY_ENVIRONMENT");
  });
});
