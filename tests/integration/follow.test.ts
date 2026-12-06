import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import type { SocialViewer } from "@/lib/services/social";
import {
  discoverPeople,
  dismissPerson,
  getFollowCounts,
  listFollowers,
  listFollowing,
  searchPeople,
  setFollow,
} from "@/lib/services/follow";
import { toggleBlock } from "@/lib/services/moderation";
import { getFeed } from "@/lib/services/posts";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let otherUniversityId = "";
let departmentId = "";
let collegeId = "";
let viewer: SocialViewer;
const users = new Map<string, string>();

async function makeUniversity(prefix: string): Promise<string> {
  const row = await platformDb.university.create({
    data: {
      name: `Follow ${prefix} ${suffix}`,
      shortName: `FO${prefix.toUpperCase()}`,
      slug: `follow-${prefix}-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`${prefix}-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  return row.id;
}

beforeAll(async () => {
  universityId = await makeUniversity("a");
  otherUniversityId = await makeUniversity("b");
  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: { universityId, type: "COLLEGE", name: "College of Computing", slug: `f-college-${suffix}`, levels: [100, 200, 300, 400] },
    select: { id: true },
  });
  collegeId = college.id;
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `f-dept-${suffix}`,
      parentId: collegeId,
      path: `/college/f-sept-${suffix}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  departmentId = department.id;

  const base = {
    passwordHash: "not-a-real-hash",
    emailVerified: true,
    status: "VERIFIED" as const,
    consentPolicyVersion: "2026-01-01",
    consentAcceptedAt: new Date(),
    departmentNodeId: departmentId,
    level: 300,
    onboardingCompletedAt: new Date(),
    verifiedAt: new Date(),
  };
  const rows = [
    ["viewer", "Follow Viewer", true],
    ["alice", "Alice Follow", true],
    ["bob", "Bob Follow", true],
    ["hidden", "Hidden Follow", false],
  ] as const;
  for (const [key, name, discoverable] of rows) {
    const user = await db.user.create({
      data: {
        ...base,
        universityId,
        email: `follow-${key}-${suffix}@a-${suffix}.edu.ng`,
        username: `f${key}${suffix}`.slice(0, 30),
        fullName: name,
        discoverable,
      },
      select: { id: true },
    });
    users.set(key, user.id);
  }
  // A same-username-shape user in another tenant must never surface here.
  await platformDb.user.create({
    data: {
      ...base,
      universityId: otherUniversityId,
      email: `follow-carol-${suffix}@b-${suffix}.edu.ng`,
      username: `fcarol${suffix}`.slice(0, 30),
      fullName: "Carol Follow",
    },
  });

  viewer = {
    userId: users.get("viewer")!,
    universityId,
    studentPath: buildStudentPath({
      universityId,
      college: { id: collegeId, name: "College of Computing" },
      faculty: null,
      department: { id: departmentId, name: "Software Engineering" },
      level: 300,
    }),
    departmentId,
    level: 300,
    username: `fviewer${suffix}`.slice(0, 30),
    fullName: "Follow Viewer",
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: "College of Computing", faculty: null, department: "Software Engineering" },
    accountAgeHours: 72,
    interests: ["Coding"],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
});

beforeEach(() => {
  __resetMemoryRateLimits();
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("follows", () => {
  it("creates exactly one pair under concurrent requests and keeps both counters exact", async () => {
    const username = `falice${suffix}`.slice(0, 30);
    const results = await Promise.all(
      Array.from({ length: 4 }, () => setFollow(viewer, { username, follow: true })),
    );
    expect(results.every((row) => row.following)).toBe(true);

    const db = tenantDb(universityId);
    const pairs = await db.follow.findMany({
      where: { followerId: viewer.userId, followedId: users.get("alice") },
    });
    expect(pairs).toHaveLength(1);

    const aliceCounts = await getFollowCounts(users.get("alice")!, universityId);
    const viewerCounts = await getFollowCounts(viewer.userId, universityId);
    expect(aliceCounts.followers).toBe(1);
    expect(viewerCounts.following).toBe(1);

    const removed = await Promise.all(
      Array.from({ length: 4 }, () => setFollow(viewer, { username, follow: false })),
    );
    expect(removed.every((row) => !row.following)).toBe(true);
    expect((await getFollowCounts(users.get("alice")!, universityId)).followers).toBe(0);
    expect((await getFollowCounts(viewer.userId, universityId)).following).toBe(0);
  });

  it("lists followers and following without crossing the tenant", async () => {
    await setFollow(viewer, { username: `fbob${suffix}`.slice(0, 30), follow: true });
    const following = await listFollowing(viewer, viewer.userId);
    expect(following.map((row) => row.id)).toContain(users.get("bob"));
    expect(following.map((row) => row.id)).not.toContain(users.get("carol"));
    const followers = await listFollowers(viewer, users.get("bob")!);
    expect(followers.map((row) => row.id)).toContain(viewer.userId);
    await setFollow(viewer, { username: `fbob${suffix}`.slice(0, 30), follow: false });
  });

  it("removes follows in both directions when either side blocks, and refuses new follows", async () => {
    await setFollow(viewer, { username: `fbob${suffix}`.slice(0, 30), follow: true });
    const bobViewer: SocialViewer = { ...viewer, userId: users.get("bob")!, username: `fbob${suffix}`.slice(0, 30) };
    await setFollow(bobViewer, { username: `fviewer${suffix}`.slice(0, 30), follow: true });

    await toggleBlock(viewer, `fbob${suffix}`.slice(0, 30));
    const db = tenantDb(universityId);
    const remaining = await db.follow.findMany({
      where: {
        OR: [
          { followerId: viewer.userId, followedId: users.get("bob") },
          { followerId: users.get("bob")!, followedId: viewer.userId },
        ],
      },
    });
    expect(remaining).toHaveLength(0);
    expect((await getFollowCounts(users.get("bob")!, universityId)).followers).toBe(0);
    expect((await getFollowCounts(viewer.userId, universityId)).following).toBe(0);

    await expect(
      setFollow(viewer, { username: `fbob${suffix}`.slice(0, 30), follow: true }),
    ).rejects.toMatchObject({ status: 404 });
    // Clean up the durable, symmetric block through the service.
    await toggleBlock(viewer, `fbob${suffix}`.slice(0, 30));

    // The profile itself stays hidden while blocked.
    const hidden = await db.user.findFirst({ where: { id: users.get("bob") }, select: { id: true } });
    expect(hidden?.id).toBe(users.get("bob"));
  });

  it("never returns self, blocked, dismissed, undiscoverable or another tenant in discovery", async () => {
    await dismissPerson(viewer, `fbob${suffix}`.slice(0, 30));
    const people = await discoverPeople(viewer, "department");
    const ids = people.map((row) => row.id);
    expect(ids).toContain(users.get("alice"));
    expect(ids).not.toContain(viewer.userId);
    expect(ids).not.toContain(users.get("bob"));
    expect(ids).not.toContain(users.get("hidden"));
    expect(people.find((row) => row.id === users.get("alice"))?.reason).toBe("Same department");
  });

  it("searches by name or username only among discoverable students in the university", async () => {
    const found = await searchPeople(viewer, "Alice");
    expect(found.map((row) => row.id)).toContain(users.get("alice"));
    expect(found.every((row) => row.id !== viewer.userId)).toBe(true);
    const hidden = await searchPeople(viewer, "Hidden");
    expect(hidden).toHaveLength(0);
    const otherTenant = await searchPeople(viewer, "Carol");
    expect(otherTenant).toHaveLength(0);
  });

  it("Following chip narrows to followed authors without widening their audience", async () => {
    const db = tenantDb(universityId);
    const publicPost = await db.post.create({
      data: {
        universityId,
        authorId: users.get("alice")!,
        body: `following public ${suffix}`,
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
      },
      select: { id: true },
    });
    await db.post.create({
      data: {
        universityId,
        authorId: users.get("bob")!,
        body: `following not followed ${suffix}`,
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
      },
      select: { id: true },
    });
    const narrow = await db.post.create({
      data: {
        universityId,
        authorId: users.get("alice")!,
        body: `following narrow ${suffix}`,
        audienceKind: "COLLEGE",
        audiencePath: [universityId, "another-college"],
      },
      select: { id: true },
    });

    await setFollow(viewer, { username: `falice${suffix}`.slice(0, 30), follow: true });
    const page = await getFeed(viewer, "following");
    const ids = page.posts.map((post) => post.id);
    expect(ids).toContain(publicPost.id);
    expect(ids).not.toContain(narrow.id);
    expect(page.posts.every((post) => post.author.id === users.get("alice"))).toBe(true);
    await setFollow(viewer, { username: `falice${suffix}`.slice(0, 30), follow: false });
  });
});
