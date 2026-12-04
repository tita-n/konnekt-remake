import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath, type StudentPath } from "@/lib/domain/academic";
import type { EventAudienceKind } from "@/lib/domain/events";
import {
  acknowledgeAnnouncement,
  getAnnouncementBanners,
  getAnnouncementDetail,
  listOfficialFeed,
} from "@/lib/services/announcements";
import { getEventDetail, getUpcomingEvent, listEvents } from "@/lib/services/events";
import {
  countNewPosts,
  createPost,
  getAuthorPosts,
  getBookmarks,
  getFeed,
  getPostDetail,
  getTrendingTags,
} from "@/lib/services/posts";
import type { SocialViewer } from "@/lib/services/social";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const marker = `audience-loader-${suffix}`;

let universityId = "";
let collegeId = "";
let facultyId = "";
let departmentId = "";
let otherDepartmentId = "";
let authorId = "";
let accountId = "";

interface ViewerFixture {
  name: string;
  level: number;
  departmentId: string;
  viewer: SocialViewer;
}

interface AudienceRow {
  key: string;
  kind: EventAudienceKind;
  scope: string[];
  levels: number[];
  postId: string;
  eventId: string;
  announcementId: string;
}

let viewers: ViewerFixture[] = [];
let audiences: AudienceRow[] = [];

function viewerPath(level: number, department: string, uni = universityId): StudentPath {
  return buildStudentPath({
    universityId: uni,
    college: { id: collegeId, name: "College of Engineering" },
    faculty: { id: facultyId, name: "Faculty of Software" },
    department: { id: department, name: "Software Engineering" },
    level,
  });
}

function makeViewer(
  name: string,
  userId: string,
  path: StudentPath,
  level: number,
  department: string,
): SocialViewer {
  return {
    userId,
    universityId,
    studentPath: path,
    departmentId: department,
    level,
    username: `${name}${suffix}`.slice(0, 30),
    fullName: name,
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: {
      college: "College of Engineering",
      faculty: "Faculty of Software",
      department: "Software Engineering",
    },
    accountAgeHours: 72,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
}

/** Independent expectation: the pre-change prefix rule, per audience kind. */
function expectVisible(audience: AudienceRow, path: StudentPath, level: number): boolean {
  if (audience.kind === "PUBLIC") {
    return audience.scope.length === 1 && audience.scope[0] === "PUBLIC" && audience.levels.length === 0;
  }
  if (audience.levels.length > 0 && !audience.levels.includes(level)) return false;
  if (audience.scope.length === 0 || audience.scope.length >= path.length) return false;
  return audience.scope.every((segment, index) => String(segment) === String(path[index]));
}

function ours(ids: readonly string[]): string[] {
  const prefix = new Set(audiences.flatMap((row) => [row.postId, row.eventId, row.announcementId]));
  return ids.filter((id) => prefix.has(id)).sort();
}

function expectedIds(kind: "post" | "event" | "announcement", viewer: ViewerFixture): string[] {
  const field = kind === "post" ? "postId" : kind === "event" ? "eventId" : "announcementId";
  return audiences
    .filter(
      (audience) =>
        expectVisible(audience, viewer.viewer.studentPath, viewer.level) &&
        audience.kind !== "COMMUNITY",
    )
    .map((audience) => audience[field])
    .sort();
}

beforeAll(async () => {
  const uni = await platformDb.university.create({
    data: {
      name: `Audience Loaders ${suffix}`,
      shortName: `AL${suffix.slice(0, 4).toUpperCase()}`,
      slug: `audience-loaders-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`loaders-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  universityId = uni.id;
  const db = tenantDb(universityId);

  const college = await db.academicNode.create({
    data: {
      universityId,
      type: "COLLEGE",
      name: "College of Engineering",
      slug: `college-${suffix}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  const faculty = await db.academicNode.create({
    data: {
      universityId,
      type: "FACULTY",
      name: "Faculty of Software",
      slug: `faculty-${suffix}`,
      levels: [100, 200, 300, 400],
      parentId: college.id,
      parentPath: `${universityId}/${college.id}`,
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
      parentId: faculty.id,
      parentPath: `${universityId}/${college.id}/${faculty.id}`,
    },
    select: { id: true },
  });
  const otherDepartment = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Civil Engineering",
      slug: `department-civil-${suffix}`,
      levels: [100, 200, 300, 400],
      parentId: faculty.id,
      parentPath: `${universityId}/${college.id}/${faculty.id}`,
    },
    select: { id: true },
  });
  collegeId = college.id;
  facultyId = faculty.id;
  departmentId = department.id;
  otherDepartmentId = otherDepartment.id;

  const baseUser = {
    passwordHash: "not-a-real-hash",
    emailVerified: true,
    status: "VERIFIED" as const,
    consentPolicyVersion: "2026-01-01",
    consentAcceptedAt: new Date(),
    onboardingCompletedAt: new Date(),
    verifiedAt: new Date(),
  };
  const author = await db.user.create({
    data: {
      ...baseUser,
      universityId,
      email: `loader-author-${suffix}@loaders-${suffix}.edu.ng`,
      username: `loadauthor${suffix}`.slice(0, 30),
      fullName: "Loader Author",
      departmentNodeId: department.id,
      level: 300,
    },
    select: { id: true },
  });
  authorId = author.id;

  const fixtures: Array<{ name: string; level: number; department: string }> = [
    { name: "same department 300", level: 300, department: departmentId },
    { name: "same department 100", level: 100, department: departmentId },
    { name: "other department 300", level: 300, department: otherDepartmentId },
  ];
  for (const [index, fixture] of fixtures.entries()) {
    const row = await db.user.create({
      data: {
        ...baseUser,
        universityId,
        email: `loader-viewer-${index}-${suffix}@loaders-${suffix}.edu.ng`,
        username: `loadview${index}${suffix}`.slice(0, 30),
        fullName: fixture.name,
        departmentNodeId: fixture.department,
        level: fixture.level,
      },
      select: { id: true },
    });
    const path = viewerPath(fixture.level, fixture.department);
    viewers.push({
      ...fixture,
      departmentId: fixture.department,
      viewer: makeViewer(fixture.name, row.id, path, fixture.level, fixture.department),
    });
  }

  const account = await db.officialAccount.create({
    data: {
      universityId,
      name: `Loader Desk ${suffix}`,
      nameNormalized: `loader desk ${suffix}`,
      slug: `loader-desk-${suffix}`,
      category: "ACADEMIC",
      description: "Audience loader announcements",
      status: "ACTIVE",
    },
    select: { id: true },
  });
  accountId = account.id;

  const definitions: Array<{
    key: string;
    kind: EventAudienceKind;
    scope: string[];
    levels: number[];
  }> = [
    { key: "public", kind: "PUBLIC", scope: ["PUBLIC"], levels: [] },
    { key: "college", kind: "COLLEGE", scope: [universityId, collegeId], levels: [] },
    {
      key: "faculty",
      kind: "FACULTY",
      scope: [universityId, collegeId, facultyId],
      levels: [],
    },
    {
      key: "department",
      kind: "DEPARTMENT",
      scope: [universityId, collegeId, facultyId, departmentId],
      levels: [],
    },
    {
      key: "level",
      kind: "LEVEL",
      scope: [universityId, collegeId, facultyId, departmentId],
      levels: [300],
    },
    {
      key: "custom",
      kind: "CUSTOM",
      scope: [universityId, collegeId, facultyId],
      levels: [200, 300],
    },
  ];

  const base = Date.now() - 60_000;
  for (const [index, definition] of definitions.entries()) {
    const createdAt = new Date(base + index * 1000);
    const post = await db.post.create({
      data: {
        universityId,
        authorId,
        type: "POST",
        body: `${marker} post ${definition.key}`,
        audienceKind: definition.kind,
        audiencePath: definition.scope,
        audienceLevels: definition.levels,
        createdAt,
      },
      select: { id: true },
    });
    const event = await db.event.create({
      data: {
        universityId,
        createdById: authorId,
        organiserKind: "USER",
        audienceKind: definition.kind,
        audiencePath: definition.scope,
        audienceLevels: definition.levels,
        title: `${marker} event ${definition.key}`,
        description: "Audience loader event",
        category: "ACADEMIC",
        startsAt: new Date(Date.now() + 86_400_000 + index * 60_000),
        endsAt: new Date(Date.now() + 90_000_000 + index * 60_000),
        venueName: "Main Auditorium",
        status: "SCHEDULED",
        createdAt,
      },
      select: { id: true },
    });
    const announcement = await db.announcement.create({
      data: {
        universityId,
        officialAccountId: accountId,
        authorId,
        category: "ACADEMIC",
        title: `${marker} announcement ${definition.key}`,
        body: `Audience loader announcement ${definition.key}`,
        audienceKind: definition.kind,
        audiencePath: definition.scope,
        audienceLevels: definition.levels,
        status: "PUBLISHED",
        publishAt: createdAt,
        publishedAt: createdAt,
        createdAt,
      },
      select: { id: true },
    });
    audiences.push({
      ...definition,
      postId: post.id,
      eventId: event.id,
      announcementId: announcement.id,
    });
  }
});

afterAll(async () => {
  const db = tenantDb(universityId);
  await db.announcementAck.deleteMany({ where: { universityId } });
  await db.announcement.deleteMany({ where: { universityId } });
  await db.officialAccount.deleteMany({ where: { universityId } });
  await db.event.deleteMany({ where: { universityId } });
  await db.post.deleteMany({ where: { universityId } });
  await db.user.deleteMany({ where: { universityId } });
  await db.academicNode.deleteMany({ where: { universityId } });
  await platformDb.university.deleteMany({ where: { id: universityId } });
});

beforeEach(() => {
  __resetMemoryRateLimits();
});

describe("every announcement loader uses the announcement-safe filter", () => {
  it("official feed and banners expose exactly the expected rows", async () => {
    for (const fixture of viewers) {
      const expected = expectedIds("announcement", fixture);
      const feed = await listOfficialFeed(fixture.viewer, { limit: 30 });
      expect(ours(feed.announcements.map((row) => row.id)), fixture.name).toEqual(expected);

      const banners = await getAnnouncementBanners(fixture.viewer);
      const bannerIds = ours(
        [banners.critical?.id, banners.official?.id].filter((id): id is string => Boolean(id)),
      );
      expect(bannerIds.every((id) => expected.includes(id)), fixture.name).toBe(true);
      if (banners.official) expect(bannerIds).toEqual([banners.official.id]);
    }
  });

  it("detail and acknowledgement resolve only for the expected rows", async () => {
    for (const fixture of viewers) {
      const expected = expectedIds("announcement", fixture);
      const hidden = audiences
        .map((row) => row.announcementId)
        .filter((id) => !expected.includes(id));
      for (const id of expected) {
        await expect(getAnnouncementDetail(fixture.viewer, id)).resolves.toBeTruthy();
      }
      for (const id of hidden) {
        await expect(getAnnouncementDetail(fixture.viewer, id)).rejects.toThrow();
      }
      const target = expected[expected.length - 1];
      if (target) {
        await expect(acknowledgeAnnouncement(fixture.viewer, target)).resolves.toMatchObject({
          acknowledged: true,
        });
        const after = await listOfficialFeed(fixture.viewer, { limit: 30 });
        expect(after.announcements.find((row) => row.id === target)?.acknowledged).toBe(true);
      }
      if (hidden[0]) {
        await expect(
          acknowledgeAnnouncement(fixture.viewer, hidden[0]),
        ).rejects.toThrow();
      }
    }
  });
});

describe("every event loader uses the event-safe filter", () => {
  it("list, upcoming and detail expose exactly the expected rows", async () => {
    for (const fixture of viewers) {
      const expected = expectedIds("event", fixture);
      const list = await listEvents(fixture.viewer, { limit: 30 });
      expect(ours(list.events.map((row) => row.id)), fixture.name).toEqual(expected);

      const upcoming = await getUpcomingEvent(fixture.viewer);
      if (upcoming) expect(expected).toContain(upcoming.id);
      else expect(expected).toEqual([]);

      const hidden = audiences
        .map((row) => row.eventId)
        .filter((id) => !expected.includes(id));
      for (const id of expected) {
        await expect(getEventDetail(fixture.viewer, id)).resolves.toBeTruthy();
      }
      for (const id of hidden) {
        await expect(getEventDetail(fixture.viewer, id)).rejects.toThrow();
      }
    }
  });
});

describe("post creation writes the scope-plus-level model", () => {
  it("stores the level preset as a department path with a level set", async () => {
    const author = viewers[0]!;
    const created = await createPost({
      viewer: author.viewer,
      type: "POST",
      body: `${marker} created level ${Date.now()}`,
      audienceId: `level:${departmentId}:${author.level}`,
      idempotencyKey: `level-create-${suffix}`,
    });
    const db = tenantDb(universityId);
    const row = await db.post.findUnique({
      where: { id: created.id },
      select: { audiencePath: true, audienceLevels: true, audienceKind: true },
    });
    expect(row).toEqual({
      audiencePath: [universityId, collegeId, facultyId, departmentId],
      audienceLevels: [author.level],
      audienceKind: "LEVEL",
    });
    await expect(getPostDetail(author.viewer, created.id)).resolves.toBeTruthy();
    await expect(getPostDetail(viewers[1]!.viewer, created.id)).resolves.toBeNull();
    await expect(getPostDetail(viewers[2]!.viewer, created.id)).resolves.toBeNull();
    await db.post.delete({ where: { id: created.id } });
  });
});

describe("every post loader uses the post-safe filter", () => {
  it("feed, count, detail, profile and hashtags expose exactly the expected rows", async () => {
    for (const fixture of viewers) {
      const expected = expectedIds("post", fixture);
      const feed = await getFeed(fixture.viewer, "all", null, 20);
      expect(ours(feed.posts.map((row) => row.id)), fixture.name).toEqual(expected);

      const count = await countNewPosts(fixture.viewer, "all", new Date(Date.now() - 3_600_000));
      expect(count, fixture.name).toBe(expected.length);

      const profile = await getAuthorPosts(fixture.viewer, authorId, 30);
      expect(ours(profile.map((row) => row.id)), fixture.name).toEqual(expected);

      const bookmarks = await getBookmarks(fixture.viewer);
      expect(ours(bookmarks.posts.map((row) => row.id)), fixture.name).toEqual([]);

      expect(await getTrendingTags(fixture.viewer, "all"), fixture.name).toEqual([]);

      const hidden = audiences.map((row) => row.postId).filter((id) => !expected.includes(id));
      for (const id of expected) {
        await expect(getPostDetail(fixture.viewer, id)).resolves.toBeTruthy();
      }
      for (const id of hidden) {
        await expect(getPostDetail(fixture.viewer, id)).resolves.toBeNull();
      }
    }
  });
});
