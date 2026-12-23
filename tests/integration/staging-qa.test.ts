import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { totpAt, verifyTotp } from "@/lib/auth/totp";
import { deriveBoxKey, openSecretWithKey } from "@/lib/security/secret-box-core";
import {
  assertStagingQaCleanupEnvironment,
  assertStagingQaFixtureEnvironment,
  cleanupStagingQaFixtures,
  createStagingQaFixtures,
  LAKESIDE_QA_SLUG,
  QA_EMAIL_DOMAIN,
  QA_EVENT_ID_PREFIX,
  QA_POST_KEY_PREFIX,
  QA_TITLE_PREFIX,
} from "../../scripts/staging-qa-lib";
import { NOVA_SLUG } from "../../scripts/staging-bootstrap-lib";

const TEST_PASSWORD = "qa-integration-password-123456";
const TEST_TOTP = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const TEST_AUTH_SECRET = "test-secret-for-konnekt-integration-only-0123456789";

async function ensureNova(): Promise<void> {
  const existing = await platformDb.university.findUnique({ where: { slug: NOVA_SLUG }, select: { id: true } });
  if (existing) return;
  await platformDb.university.create({
    data: {
      name: "Nova University",
      shortName: "Nova",
      slug: NOVA_SLUG,
      status: "ACTIVE",
      accentColor: "#4F46E5",
      studentEmailDomains: ["student.nova.edu.ng", "nova.edu.ng"],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
      featureFlags: { campusVoice: false, communities: true, events: true, messaging: true },
    },
  });
}

beforeAll(async () => {
  await ensureNova();
  await cleanupStagingQaFixtures(platformDb);
});

afterAll(async () => {
  await cleanupStagingQaFixtures(platformDb).catch(() => undefined);
  await platformDb.$disconnect();
});

describe("staging QA fixtures", () => {
  it("refuses any environment except explicit staging and validates secrets by shape only", () => {
    expect(() => assertStagingQaFixtureEnvironment({})).toThrow(/DEPLOY_ENVIRONMENT/);
    expect(() => assertStagingQaFixtureEnvironment({ DEPLOY_ENVIRONMENT: "production" })).toThrow(
      /DEPLOY_ENVIRONMENT/,
    );
    expect(() =>
      assertStagingQaFixtureEnvironment({ DEPLOY_ENVIRONMENT: "staging", VERCEL_ENV: "production" }),
    ).toThrow(/VERCEL_ENV/);
    const base = {
      DEPLOY_ENVIRONMENT: "staging",
      APP_URL: "https://staging.example",
      DATABASE_URL: "postgresql://db/konnekt",
      EMAIL_REDIRECT_TO: "qa@example.test",
      AUTH_SECRET: "test-secret",
      STAGING_QA_PASSWORD: TEST_PASSWORD,
      STAGING_QA_TOTP_SECRET: TEST_TOTP,
    };
    expect(() => assertStagingQaFixtureEnvironment(base)).not.toThrow();
    expect(() => assertStagingQaFixtureEnvironment({ ...base, STAGING_QA_PASSWORD: "short" })).toThrow(
      /STAGING_QA_PASSWORD/,
    );
    expect(() =>
      assertStagingQaFixtureEnvironment({ ...base, STAGING_QA_TOTP_SECRET: "not-base32!" }),
    ).toThrow(/STAGING_QA_TOTP_SECRET/);
    expect(() =>
      assertStagingQaCleanupEnvironment({
        DEPLOY_ENVIRONMENT: "staging",
        APP_URL: "https://staging.example",
        DATABASE_URL: "postgresql://db/konnekt",
      }),
    ).not.toThrow();
    expect(() =>
      assertStagingQaCleanupEnvironment({
        DEPLOY_ENVIRONMENT: "staging",
        APP_URL: "http://staging.example",
        DATABASE_URL: "postgresql://db/konnekt",
      }),
    ).toThrow(/APP_URL/);
  });

  it("creates the complete labelled fixture idempotently and cleanup removes it idempotently", async () => {
    const first = await createStagingQaFixtures(platformDb, {
      password: TEST_PASSWORD,
      totpSecret: TEST_TOTP,
      authSecret: TEST_AUTH_SECRET,
    });
    expect(first.counts).toMatchObject({
      students: 4,
      reviewer: 1,
      moderator: 1,
      officer: 1,
      universityAdmin: 1,
      communities: 4,
      officialAccounts: 1,
      announcements: 2,
      events: 6,
      posts: 6,
    });

    const fixtureUsers = await platformDb.user.findMany({
      where: { email: { endsWith: `@${QA_EMAIL_DOMAIN}` } },
      include: { roles: true, mfa: true },
    });
    expect(fixtureUsers).toHaveLength(8);
    expect(fixtureUsers.some((user) => user.roles.some((role) => role.role === "PLATFORM_ADMIN"))).toBe(false);
    expect(fixtureUsers.filter((user) => user.fullName.startsWith(QA_TITLE_PREFIX))).toHaveLength(8);
    const admin = fixtureUsers.find((user) => user.fullName === `${QA_TITLE_PREFIX}University Admin`);
    expect(admin?.roles.map((role) => role.role)).toContain("UNIVERSITY_ADMIN");
    expect(admin?.mfa?.confirmedAt).toBeTruthy();
    expect(openSecretWithKey(admin!.mfa!.secret, deriveBoxKey(TEST_AUTH_SECRET))).toBe(TEST_TOTP);
    expect(verifyTotp(TEST_TOTP, totpAt(TEST_TOTP, new Date()))).toBe(true);

    expect(await platformDb.roleAssignment.count({ where: { userId: { in: fixtureUsers.map((u) => u.id) } } })).toBe(4);
    expect(await platformDb.community.count({ where: { name: { startsWith: QA_TITLE_PREFIX } } })).toBe(4);
    expect(await platformDb.officialAccount.count({ where: { slug: "qa-ict-office" } })).toBe(1);
    expect(await platformDb.announcement.count({ where: { title: { startsWith: QA_TITLE_PREFIX } } })).toBe(2);
    expect(await platformDb.event.count({ where: { title: { startsWith: QA_TITLE_PREFIX } } })).toBe(6);
    expect(await platformDb.post.count({ where: { idempotencyKey: { startsWith: QA_POST_KEY_PREFIX } } })).toBe(6);
    expect(await platformDb.university.count({ where: { slug: LAKESIDE_QA_SLUG } })).toBe(1);

    const live = await platformDb.event.findUnique({ where: { id: `${QA_EVENT_ID_PREFIX}event-live` } });
    expect(live?.startsAt.getTime()).toBeLessThan(Date.now());
    expect(live?.endsAt.getTime()).toBeGreaterThan(Date.now());
    const full = await platformDb.event.findUnique({
      where: { id: `${QA_EVENT_ID_PREFIX}event-full` },
      include: { rsvps: true },
    });
    expect(full?.capacity).toBe(1);
    expect(full?.waitlistEnabled).toBe(true);
    expect(full?.rsvps.map((rsvp) => rsvp.status).sort()).toEqual(["GOING", "WAITLISTED"]);

    const second = await createStagingQaFixtures(platformDb, {
      password: TEST_PASSWORD,
      totpSecret: TEST_TOTP,
      authSecret: TEST_AUTH_SECRET,
    });
    expect(second.novaUniversityId).toBe(first.novaUniversityId);
    expect(await platformDb.user.count({ where: { email: { endsWith: `@${QA_EMAIL_DOMAIN}` } } })).toBe(8);
    expect(await platformDb.roleAssignment.count({ where: { userId: { in: fixtureUsers.map((u) => u.id) } } })).toBe(4);
    expect(await platformDb.community.count({ where: { name: { startsWith: QA_TITLE_PREFIX } } })).toBe(4);
    expect(await platformDb.event.count({ where: { title: { startsWith: QA_TITLE_PREFIX } } })).toBe(6);
    expect(await platformDb.post.count({ where: { idempotencyKey: { startsWith: QA_POST_KEY_PREFIX } } })).toBe(6);
    expect(await platformDb.university.count({ where: { slug: LAKESIDE_QA_SLUG } })).toBe(1);

    const cleaned = await cleanupStagingQaFixtures(platformDb);
    expect(cleaned.deleted).toMatchObject({
      announcements: 2,
      events: 6,
      posts: 6,
      officialAccounts: 1,
      communities: 4,
      users: 8,
      universities: 1,
    });
    expect(cleaned.retained).toEqual({ usersWithAuditHistory: 0, universitiesWithUsers: 0 });
    expect(await platformDb.user.count({ where: { email: { endsWith: `@${QA_EMAIL_DOMAIN}` } } })).toBe(0);
    expect(await platformDb.community.count({ where: { name: { startsWith: QA_TITLE_PREFIX } } })).toBe(0);
    expect(await platformDb.event.count({ where: { title: { startsWith: QA_TITLE_PREFIX } } })).toBe(0);
    expect(await platformDb.officialAccount.count({ where: { slug: "qa-ict-office" } })).toBe(0);
    expect(await platformDb.university.count({ where: { slug: LAKESIDE_QA_SLUG } })).toBe(0);

    const again = await cleanupStagingQaFixtures(platformDb);
    expect(again.deleted).toEqual({
      announcements: 0,
      events: 0,
      posts: 0,
      officialAccounts: 0,
      communities: 0,
      users: 0,
      academicNodes: 0,
      universities: 0,
    });
    expect(again.retained).toEqual({ usersWithAuditHistory: 0, universitiesWithUsers: 0 });

    const audits = await platformDb.auditLog.findMany({
      where: { action: { in: ["staging.qa_fixtures", "staging.qa_cleanup"] } },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    expect(audits.filter((row) => row.action === "staging.qa_fixtures").length).toBeGreaterThanOrEqual(2);
    expect(audits.filter((row) => row.action === "staging.qa_cleanup").length).toBeGreaterThanOrEqual(3);
    for (const audit of audits) {
      expect(audit.actorId).toBeNull();
      const metadata = JSON.stringify(audit.metadata);
      expect(metadata).not.toContain(TEST_PASSWORD);
      expect(metadata).not.toContain(TEST_TOTP);
    }
  }, 60_000);
});
