import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import type { SocialViewer } from "@/lib/services/social";
import { createCommunity } from "@/lib/services/communities";
import { createEvent } from "@/lib/services/events";
import { createPost } from "@/lib/services/posts";
import { SocialError } from "@/lib/posts/errors";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let departmentId = "";
let userId = "";

function makeViewer(overrides: {
  accountAgeHours?: number;
  exemptStaff?: boolean;
  reviewerVerified?: boolean;
  waitHours?: number;
} = {}): SocialViewer {
  const waitHours = overrides.waitHours ?? 24;
  const createdAt = new Date(Date.now() - (overrides.accountAgeHours ?? 1) * 3_600_000);
  return {
    userId,
    universityId,
    studentPath: buildStudentPath({
      universityId,
      department: { id: departmentId, name: "Software Engineering" },
      level: 300,
    }),
    departmentId,
    level: 300,
    username: `wait${suffix}`,
    fullName: "Wait Tester",
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: null, faculty: null, department: "Software Engineering" },
    accountAgeHours: overrides.accountAgeHours ?? 1,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
    creationWait: {
      policy: { newAccountWaitHours: waitHours, exemptStaff: true },
      subject: {
        createdAt,
        isExemptStaff: overrides.exemptStaff ?? false,
        reviewerVerified: overrides.reviewerVerified ?? false,
      },
    },
  };
}

beforeAll(async () => {
  const university = await platformDb.university.create({
    data: {
      name: `Wait Test ${suffix}`,
      shortName: "WT",
      slug: `wait-test-${suffix}`,
      status: "ACTIVE",
      studentEmailDomains: [`wait-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  universityId = university.id;
  const db = tenantDb(universityId);
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `swe-${suffix}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  departmentId = department.id;
  const user = await db.user.create({
    data: {
      universityId,
      email: `wait-${suffix}@wait-${suffix}.edu.ng`,
      username: `wait${suffix}`.slice(0, 30),
      fullName: "Wait Tester",
      passwordHash: "x",
      status: "VERIFIED",
      emailVerified: true,
      departmentNodeId: departmentId,
      level: 300,
      onboardingCompletedAt: new Date(),
      consentPolicyVersion: "2026-01-01",
      consentAcceptedAt: new Date(),
    },
    select: { id: true },
  });
  userId = user.id;
});

afterAll(async () => {
  const db = tenantDb(universityId);
  await db.post.deleteMany({ where: { universityId } }).catch(() => undefined);
  await db.draft.deleteMany({ where: { universityId } }).catch(() => undefined);
  await db.user.deleteMany({ where: { universityId } }).catch(() => undefined);
  await db.academicNode.deleteMany({ where: { universityId } }).catch(() => undefined);
  await platformDb.university.delete({ where: { id: universityId } }).catch(() => undefined);
  await platformDb.$disconnect();
});

describe("per-university creation wait", () => {
  it("blocks a young non-exempt account with the exact unlock message before validation", async () => {
    const viewer = makeViewer();
    await expect(
      createCommunity({ viewer, name: "Young Circle", description: "", category: "ACADEMIC", privacy: "PUBLIC" }),
    ).rejects.toMatchObject({ status: 403, message: expect.stringContaining("You can create communities from") });
    await expect(
      createEvent(viewer, {
        title: "",
        description: "",
        category: "MEETUP",
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
        audienceLevels: [],
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 90_000_000),
        venueName: "",
      }),
    ).rejects.toMatchObject({ status: 403, code: "account_too_new" });
  });

  it("lets the request through to normal validation for exempt staff, reviewer-verified accounts and 0-hour universities", async () => {
    const variants = [
      makeViewer({ exemptStaff: true }),
      makeViewer({ reviewerVerified: true }),
      makeViewer({ waitHours: 0 }),
      makeViewer({ accountAgeHours: 25 }),
    ];
    for (const [index, base] of variants.entries()) {
      const viewer = { ...base, userId: `${base.userId}-${index}` };
      await expect(
        createCommunity({ viewer, name: "Open Circle", description: "", category: "ACADEMIC", privacy: "PUBLIC" }),
      ).rejects.toSatisfy((error: unknown) => error instanceof SocialError && error.status === 400);
    }
  });
});

describe("post retry idempotency", () => {
  it("returns the same post when the same idempotency key is replayed after timeout/5xx/offline retries and clears the draft", async () => {
    const viewer = makeViewer({ accountAgeHours: 72 });
    const key = `retry-${suffix}`;
    const draftId = `draft-${suffix}`;
    const db = tenantDb(universityId);
    await db.draft.create({
      data: {
        universityId,
        userId,
        clientDraftId: draftId,
        contextKey: "post",
        type: "POST",
        version: 1,
        clientUpdatedAt: new Date(),
        payload: { body: "retry proof" },
        audience: { id: "university", label: "Public" },
      },
    });
    const input = {
      viewer,
      type: "POST" as const,
      body: `Idempotent retry ${suffix}`,
      audienceId: `university:${universityId}`,
      audience: { path: ["PUBLIC"], levels: [] },
      idempotencyKey: key,
      draftClientDraftId: draftId,
    };
    // First attempt succeeds server-side (imagine the response was lost on a
    // timeout or a 5xx). The next two retries represent reconnect attempts.
    const first = await createPost(input);
    const second = await createPost(input);
    const third = await createPost(input);
    expect(second.id).toBe(first.id);
    expect(third.id).toBe(first.id);
    const count = await db.post.count({ where: { authorId: userId, idempotencyKey: key } });
    expect(count).toBe(1);
    const drafts = await db.draft.count({ where: { userId, clientDraftId: draftId } });
    expect(drafts).toBe(0);
  });
});
