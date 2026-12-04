import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath, canSee, type StudentPath } from "@/lib/domain/academic";
import {
  visibleAnnouncementAudienceFilter,
  visiblePostAudienceFilter,
} from "@/lib/domain/audience";
import { visibleEventAudienceFilter } from "@/lib/domain/events";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let otherUniversityId = "";
let collegeId = "";
let facultyId = "";
let departmentId = "";
let otherDepartmentId = "";
let authorId = "";

interface LegacyAudience {
  key: string;
  kind: "PUBLIC" | "COLLEGE" | "FACULTY" | "DEPARTMENT" | "LEVEL";
  /** The pre-change representation, used as the differential oracle. */
  legacyPath: string[];
  scopePath: string[];
  levels: number[];
}

let audiences: LegacyAudience[] = [];

function viewerPath(level: number, department = departmentId, uni = universityId): StudentPath {
  return buildStudentPath({
    universityId: uni,
    college: { id: collegeId, name: "Engineering" },
    faculty: { id: facultyId, name: "Software" },
    department: { id: department, name: "Software Engineering" },
    level,
  });
}

/** The rule before this change: PUBLIC, or an exact prefix of the viewer path. */
function legacyCanSee(viewer: StudentPath, kind: string, legacyPath: string[]): boolean {
  if (kind === "PUBLIC") return legacyPath.length === 1 && legacyPath[0] === "PUBLIC";
  return canSee(viewer, legacyPath);
}

beforeAll(async () => {
  const uni = await platformDb.university.create({
    data: {
      name: `Audience Differential ${suffix}`,
      shortName: `AD${suffix.slice(0, 4).toUpperCase()}`,
      slug: `audience-differential-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`differential-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  universityId = uni.id;
  const other = await platformDb.university.create({
    data: {
      name: `Audience Differential Other ${suffix}`,
      shortName: `ADO${suffix.slice(0, 3).toUpperCase()}`,
      slug: `audience-differential-other-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`differential-other-${suffix}.edu.ng`],
    },
    select: { id: true },
  });
  otherUniversityId = other.id;

  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: { universityId, type: "COLLEGE", name: "College of Engineering", slug: `college-${suffix}`, levels: [100, 200, 300, 400] },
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

  const author = await db.user.create({
    data: {
      universityId,
      email: `differential-author-${suffix}@differential-${suffix}.edu.ng`,
      username: `diffauthor${suffix}`.slice(0, 30),
      passwordHash: "not-a-real-hash",
      fullName: "Differential Author",
      emailVerified: true,
      status: "VERIFIED",
      departmentNodeId: department.id,
      level: 300,
      consentPolicyVersion: "2026-01-01",
      consentAcceptedAt: new Date(),
      onboardingCompletedAt: new Date(),
      verifiedAt: new Date(),
    },
    select: { id: true },
  });
  authorId = author.id;

  audiences = [
    { key: "public", kind: "PUBLIC", legacyPath: ["PUBLIC"], scopePath: ["PUBLIC"], levels: [] },
    { key: "college", kind: "COLLEGE", legacyPath: [universityId, collegeId], scopePath: [universityId, collegeId], levels: [] },
    {
      key: "faculty",
      kind: "FACULTY",
      legacyPath: [universityId, collegeId, facultyId],
      scopePath: [universityId, collegeId, facultyId],
      levels: [],
    },
    {
      key: "department",
      kind: "DEPARTMENT",
      legacyPath: [universityId, collegeId, facultyId, departmentId],
      scopePath: [universityId, collegeId, facultyId, departmentId],
      levels: [],
    },
    {
      key: "level",
      kind: "LEVEL",
      legacyPath: [universityId, collegeId, facultyId, departmentId, "300"],
      scopePath: [universityId, collegeId, facultyId, departmentId],
      levels: [300],
    },
  ];

  const base = Date.now() - 60_000;
  await db.post.createMany({
    data: audiences.map((audience, index) => ({
      universityId,
      authorId,
      type: "POST" as const,
      body: `differential ${audience.key} ${suffix}`,
      audienceKind: audience.kind,
      audiencePath: audience.scopePath,
      audienceLevels: audience.levels,
      createdAt: new Date(base + index * 1000),
    })),
  });
  const account = await db.officialAccount.create({
    data: {
      universityId,
      name: `Differential Desk ${suffix}`,
      nameNormalized: `differential desk ${suffix}`,
      slug: `differential-desk-${suffix}`,
      category: "ACADEMIC",
      description: "Differential announcements",
      status: "ACTIVE",
    },
    select: { id: true },
  });
  await db.announcement.createMany({
    data: audiences.map((audience, index) => ({
      universityId,
      officialAccountId: account.id,
      authorId,
      category: "ACADEMIC" as const,
      title: `Differential ${audience.key} ${suffix}`,
      body: `Differential announcement ${audience.key} ${suffix}`,
      audienceKind: audience.kind,
      audiencePath: audience.scopePath,
      audienceLevels: audience.levels,
      status: "PUBLISHED" as const,
      publishAt: new Date(base),
      publishedAt: new Date(base),
      createdAt: new Date(base + index * 1000),
    })),
  });
  await db.event.createMany({
    data: audiences.map((audience, index) => ({
      universityId,
      createdById: authorId,
      organiserKind: "USER" as const,
      audienceKind: audience.kind,
      audiencePath: audience.scopePath,
      audienceLevels: audience.levels,
      title: `Differential ${audience.key} ${suffix}`,
      description: "Differential event",
      category: "ACADEMIC" as const,
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      venueName: "Main Auditorium",
      createdAt: new Date(base + index * 1000),
    })),
  });
});

afterAll(async () => {
  const db = tenantDb(universityId);
  await db.announcement.deleteMany({ where: { universityId } });
  await db.officialAccount.deleteMany({ where: { universityId } });
  await db.event.deleteMany({ where: { universityId } });
  await db.post.deleteMany({ where: { universityId } });
  await db.user.deleteMany({ where: { universityId } });
  await db.academicNode.deleteMany({ where: { universityId } });
  await platformDb.university.deleteMany({ where: { id: { in: [universityId, otherUniversityId] } } });
});

const viewers = [
  { name: "same department 100", level: 100, department: () => departmentId },
  { name: "same department 300", level: 300, department: () => departmentId },
  { name: "same department 400", level: 400, department: () => departmentId },
  { name: "other department 300", level: 300, department: () => otherDepartmentId },
];

describe("differential: legacy audiences return the same visible rows and order", () => {
  for (const viewer of viewers) {
    it(`posts match the pre-change rule for ${viewer.name}`, async () => {
      const path = viewerPath(viewer.level, viewer.department());
      const db = tenantDb(universityId);
      const actual = await db.post.findMany({
        where: { status: "ACTIVE", ...visiblePostAudienceFilter(path) },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, audienceKind: true },
      });
      const all = await db.post.findMany({
        where: { status: "ACTIVE" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const expected = all
        .filter((_, index) => {
          const audience = audiences[index]!;
          return legacyCanSee(path, audience.kind, audience.legacyPath);
        })
        .map((row) => row.id);
      expect(actual.map((row) => row.id)).toEqual(expected);
    });

    it(`announcements match the pre-change rule for ${viewer.name}`, async () => {
      const path = viewerPath(viewer.level, viewer.department());
      const db = tenantDb(universityId);
      const now = new Date();
      const actual = await db.announcement.findMany({
        where: { status: "PUBLISHED", publishedAt: { lte: now }, ...visibleAnnouncementAudienceFilter(path) },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const all = await db.announcement.findMany({
        where: { status: "PUBLISHED", publishedAt: { lte: now } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const expected = all
        .filter((_, index) => {
          const audience = audiences[index]!;
          return legacyCanSee(path, audience.kind, audience.legacyPath);
        })
        .map((row) => row.id);
      expect(actual.map((row) => row.id)).toEqual(expected);
    });

    it(`events match the pre-change rule for ${viewer.name}`, async () => {
      const path = viewerPath(viewer.level, viewer.department());
      const db = tenantDb(universityId);
      const actual = await db.event.findMany({
        where: { AND: [{ communityId: null }, visibleEventAudienceFilter(path)] },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const all = await db.event.findMany({
        where: { communityId: null },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
      });
      const expected = all
        .filter((_, index) => {
          const audience = audiences[index]!;
          return legacyCanSee(path, audience.kind, audience.legacyPath);
        })
        .map((row) => row.id);
      expect(actual.map((row) => row.id)).toEqual(expected);
    });
  }

  it("never widens beyond the tenant", () => {
    const path = viewerPath(300, departmentId, otherUniversityId);
    const filter = visiblePostAudienceFilter(path);
    expect(JSON.stringify(filter)).toContain(otherUniversityId);
    expect(JSON.stringify(filter)).not.toContain(universityId);
  });
});

describe("migration backfill", () => {
  it("rewrites a legacy LEVEL row once and is idempotent", async () => {
    const db = tenantDb(universityId);
    const legacyPath = [universityId, collegeId, facultyId, departmentId, "200"];
    const created = await db.post.create({
      data: {
        universityId,
        authorId,
        type: "POST",
        body: `legacy backfill ${suffix}`,
        audienceKind: "LEVEL",
        audiencePath: legacyPath,
      },
      select: { id: true },
    });
    const backfill = `
      UPDATE "Post"
      SET "audienceLevels" = ARRAY[("audiencePath"[array_length("audiencePath", 1)])::INTEGER],
          "audiencePath" = "audiencePath"[1:array_length("audiencePath", 1) - 1]
      WHERE "audienceKind" = 'LEVEL'
        AND array_length("audiencePath", 1) >= 2
        AND cardinality("audienceLevels") = 0
        AND "id" = '${created.id}'
    `;
    await platformDb.$executeRawUnsafe(backfill);
    const once = await db.post.findUnique({
      where: { id: created.id },
      select: { audiencePath: true, audienceLevels: true, audienceKind: true },
    });
    expect(once).toEqual({
      audiencePath: [universityId, collegeId, facultyId, departmentId],
      audienceLevels: [200],
      audienceKind: "LEVEL",
    });
    await platformDb.$executeRawUnsafe(backfill);
    const twice = await db.post.findUnique({
      where: { id: created.id },
      select: { audiencePath: true, audienceLevels: true, audienceKind: true },
    });
    expect(twice).toEqual(once);
  });
});
