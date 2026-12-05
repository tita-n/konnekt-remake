import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import { FEED_FILTERS } from "@/lib/domain/posts";
import type { FeedFilter } from "@/lib/posts/types";
import { listEvents } from "@/lib/services/events";
import {
  getCommunityPage,
  listDiscoverCommunities,
  listMyCommunities,
  listSuggestedCommunities,
  listTrendingCommunities,
  searchCommunities,
} from "@/lib/services/communities";
import { getCommunityFeed, getFeed } from "@/lib/services/posts";
import type { SocialViewer } from "@/lib/services/social";
import { __runWithPerfState, getPerfState, sequentialRounds } from "@/lib/perf/trace";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let otherUniversityId = "";
let viewer: SocialViewer;
let communityId = "";
let otherCommunityId = "";
const ids = new Map<string, string>();
const markers = {
  public: `audience public ${suffix}`,
  college: `audience college ${suffix}`,
  faculty: `audience faculty ${suffix}`,
  department: `audience department ${suffix}`,
  level: `audience level ${suffix}`,
  collegeLevel300: `audience college 300 ${suffix}`,
  collegeLevel100: `audience college 100 ${suffix}`,
  joinedCommunity: `audience joined community ${suffix}`,
  otherCommunity: `audience other community ${suffix}`,
  otherUniversity: `audience other university ${suffix}`,
};

async function seedUniversity(prefix: string): Promise<string> {
  const row = await platformDb.university.create({
    data: {
      name: `Audience ${prefix} ${suffix}`,
      shortName: `AU${prefix.toUpperCase()}`,
      slug: `audience-${prefix}-${suffix}`,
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
  universityId = await seedUniversity("a");
  otherUniversityId = await seedUniversity("b");
  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: {
      universityId,
      type: "COLLEGE",
      name: "College of Computing",
      slug: `college-${suffix}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  const faculty = await db.academicNode.create({
    data: {
      universityId,
      type: "FACULTY",
      name: "Faculty of Science",
      slug: `faculty-${suffix}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `department-${suffix}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  const baseUser = {
    passwordHash: "not-a-real-hash",
    emailVerified: true,
    status: "VERIFIED" as const,
    consentPolicyVersion: "2026-01-01",
    consentAcceptedAt: new Date(),
    departmentNodeId: department.id,
    level: 300,
    onboardingCompletedAt: new Date(),
    verifiedAt: new Date(),
  };
  const viewerRow = await db.user.create({
    data: {
      ...baseUser,
      universityId,
      email: `audience-viewer-${suffix}@a-${suffix}.edu.ng`,
      username: `aud${suffix}`.slice(0, 30),
      fullName: "Audience Viewer",
    },
    select: { id: true },
  });
  const authorRow = await db.user.create({
    data: {
      ...baseUser,
      universityId,
      email: `audience-author-${suffix}@a-${suffix}.edu.ng`,
      username: `audauthor${suffix}`.slice(0, 30),
      fullName: "Audience Author",
    },
    select: { id: true },
  });
  viewer = {
    userId: viewerRow.id,
    universityId,
    studentPath: buildStudentPath({
      universityId,
      college: { id: college.id, name: "College of Computing" },
      faculty: { id: faculty.id, name: "Faculty of Science" },
      department: { id: department.id, name: "Software Engineering" },
      level: 300,
    }),
    departmentId: department.id,
    level: 300,
    username: `aud${suffix}`,
    fullName: "Audience Viewer",
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: "College of Computing", faculty: "Faculty of Science", department: "Software Engineering" },
    accountAgeHours: 72,
    interests: ["Coding"],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };

  // Created directly so this integration fixture leaves no AuditLog rows behind;
  // the log is append-only and would block deleting its users afterwards.
  const joined = await db.community.create({
    data: {
      universityId,
      name: `Audience Joined ${suffix}`,
      nameNormalized: `audience joined ${suffix}`,
      slug: `audience-joined-${suffix}`,
      description: "The viewer belongs here, so its posts are in scope.",
      category: "OTHER",
      privacy: "PUBLIC",
      createdById: viewer.userId,
      memberCount: 1,
    },
    select: { id: true },
  });
  communityId = joined.id;
  await db.communityMember.create({
    data: {
      universityId,
      communityId,
      userId: viewer.userId,
      role: "OWNER",
      status: "ACTIVE",
    },
  });
  const other = await db.community.create({
    data: {
      universityId,
      name: `Audience Other ${suffix}`,
      nameNormalized: `audience other ${suffix}`,
      slug: `audience-other-${suffix}`,
      description: "The viewer does not belong here.",
      category: "OTHER",
      privacy: "PUBLIC",
      createdById: authorRow.id,
      memberCount: 1,
    },
    select: { id: true },
  });
  otherCommunityId = other.id;
  await db.communityMember.create({
    data: {
      universityId,
      communityId: otherCommunityId,
      userId: authorRow.id,
      role: "OWNER",
      status: "ACTIVE",
    },
  });

  const rows = [
    { key: "public", audiencePath: ["PUBLIC"], audienceKind: "PUBLIC" as const, communityId: null },
    {
      key: "college",
      audiencePath: [universityId, college.id],
      audienceKind: "COLLEGE" as const,
      communityId: null,
    },
    {
      key: "faculty",
      audiencePath: [universityId, college.id, faculty.id],
      audienceKind: "FACULTY" as const,
      communityId: null,
    },
    {
      key: "department",
      audiencePath: [universityId, college.id, faculty.id, department.id],
      audienceKind: "DEPARTMENT" as const,
      communityId: null,
    },
    {
      key: "level",
      audiencePath: [universityId, college.id, faculty.id, department.id],
      audienceLevels: [300],
      audienceKind: "LEVEL" as const,
      communityId: null,
    },
    {
      key: "collegeLevel300",
      audiencePath: [universityId, college.id],
      audienceLevels: [100, 300],
      audienceKind: "CUSTOM" as const,
      communityId: null,
    },
    {
      key: "collegeLevel100",
      audiencePath: [universityId, college.id],
      audienceLevels: [100, 200],
      audienceKind: "CUSTOM" as const,
      communityId: null,
    },
    {
      key: "joinedCommunity",
      audiencePath: ["COMMUNITY"],
      audienceKind: "COMMUNITY" as const,
      communityId,
    },
    {
      key: "otherCommunity",
      audiencePath: ["COMMUNITY"],
      audienceKind: "COMMUNITY" as const,
      communityId: otherCommunityId,
    },
    {
      key: "otherUniversity",
      audiencePath: ["PUBLIC"],
      audienceKind: "PUBLIC" as const,
      communityId: null,
      universityId: otherUniversityId,
    },
  ];

  await platformDb.event.create({
    data: {
      universityId,
      createdById: authorRow.id,
      organiserKind: "USER",
      audienceKind: "PUBLIC",
      audiencePath: [universityId],
      title: `Audience event ${suffix}`,
      description: "A public event used to keep the events hub query budget honest.",
      category: "MEETUP",
      startsAt: new Date(Date.now() + 60 * 60 * 1000),
      endsAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      venueName: "Main Hall",
      status: "SCHEDULED",
    },
    select: { id: true },
  });

  for (const row of rows) {
    const created = await platformDb.post.create({
      data: {
        universityId: row.universityId ?? universityId,
        authorId: authorRow.id,
        type: "POST",
        body: markers[row.key as keyof typeof markers],
        audiencePath: row.audiencePath,
        audienceLevels: (row as { audienceLevels?: number[] }).audienceLevels ?? [],
        audienceKind: row.audienceKind,
        communityId: row.communityId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    ids.set(row.key, created.id);
  }
}, 30_000);

afterAll(async () => {
  await platformDb.event.deleteMany({ where: { OR: [{ universityId }, { universityId: otherUniversityId }] } });
  await platformDb.post.deleteMany({ where: { OR: [{ universityId }, { universityId: otherUniversityId }] } });
  await platformDb.community.deleteMany({ where: { OR: [{ universityId }, { universityId: otherUniversityId }] } });
  await platformDb.user.deleteMany({ where: { OR: [{ universityId }, { universityId: otherUniversityId }] } });
  await platformDb.academicNode.deleteMany({ where: { OR: [{ universityId }, { universityId: otherUniversityId }] } });
  await platformDb.university.deleteMany({ where: { id: { in: [universityId, otherUniversityId] } } });
  await platformDb.$disconnect();
});

async function feedBodies(filter: FeedFilter): Promise<Set<string>> {
  const page = await getFeed(viewer, filter);
  return new Set(page.posts.map((post) => post.body));
}

describe("Pulse audience filters", () => {
  it("keeps the Pulse feed inside three sequential database waves", async () => {
    const state = await __runWithPerfState(async () => {
      await getFeed(viewer, "all");
      return getPerfState();
    });
    expect(state).toBeDefined();
    expect(state!.dbQueries).toBeGreaterThan(0);
    expect(sequentialRounds(state!.dbIntervals)).toBeLessThanOrEqual(3);
  });

  it("keeps the events hub inside four sequential database waves", async () => {
    const state = await __runWithPerfState(async () => {
      await listEvents(viewer, { tab: "for-you" });
      return getPerfState();
    });
    expect(state).toBeDefined();
    expect(state!.dbQueries).toBeGreaterThan(0);
    expect(sequentialRounds(state!.dbIntervals)).toBeLessThanOrEqual(4);
  });

  it("covers every filter the Create/feed UI can offer", () => {
    expect([...FEED_FILTERS]).toEqual([
      "all",
      "following",
      "level",
      "department",
      "college",
      "faculty",
      "public",
      "communities",
    ]);
  });

  it("returns only the posts inside each selected audience", async () => {
    const all = await feedBodies("all");
    expect(all).toEqual(
      new Set([
        markers.public,
        markers.college,
        markers.faculty,
        markers.department,
        markers.level,
        markers.collegeLevel300,
        markers.joinedCommunity,
      ]),
    );

    const expectations: Array<[FeedFilter, string[]]> = [
      ["level", [markers.level, markers.collegeLevel300]],
      ["department", [markers.department]],
      ["college", [markers.college]],
      ["faculty", [markers.faculty]],
      ["public", [markers.public]],
      ["communities", [markers.joinedCommunity]],
    ];
    for (const [filter, expected] of expectations) {
      const bodies = await feedBodies(filter);
      expect([...bodies].sort(), filter).toEqual([...expected].sort());
      expect(bodies.has(markers.otherUniversity), filter).toBe(false);
      expect(bodies.has(markers.otherCommunity), filter).toBe(false);
    }
  });
});

describe("Communities surfaces", () => {
  it("never shows an academic or unjoined-community post", async () => {
    const page = await getCommunityPage(viewer, `audience-joined-${suffix}`);
    expect(page).not.toBeNull();
    const serialized = JSON.stringify(page);
    for (const marker of Object.values(markers)) {
      expect(serialized).not.toContain(marker);
    }

    const feed = await getCommunityFeed(viewer, communityId, "latest");
    expect(feed?.posts.map((post) => post.body)).toEqual([markers.joinedCommunity]);
  });

  it("keeps hub, discovery, search and trending payloads post-free", async () => {
    const surfaces = await Promise.all([
      listMyCommunities(viewer),
      listDiscoverCommunities(viewer, { cursor: null }),
      listSuggestedCommunities(viewer),
      listTrendingCommunities(viewer),
      searchCommunities(viewer, `Audience ${suffix}`),
    ]);
    const serialized = JSON.stringify(surfaces);
    for (const marker of Object.values(markers)) {
      expect(serialized).not.toContain(marker);
    }
  });
});
