import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import { canSeePost } from "@/lib/domain/posts";
import { visiblePostAudienceFilter } from "@/lib/domain/audience";
import { createPost } from "@/lib/services/posts";
import { createEvent } from "@/lib/services/events";
import { assignOfficer, removeOfficer } from "@/lib/services/officers";
import { estimateAudienceReach } from "@/lib/services/audience";
import type { SocialViewer } from "@/lib/services/social";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let collegeId = "";
let facultyId = "";
let departmentId = "";
let adminId = "";
let studentId = "";
let officerId = ""

function viewer(input: {
  userId: string;
  level: number;
  isUniversityAdmin?: boolean;
  officerScopePaths?: string[][];
  isOfficialStaff?: boolean;
}): SocialViewer {
  return {
    userId: input.userId,
    universityId,
    studentPath: buildStudentPath({
      universityId,
      college: { id: collegeId, name: "Engineering" },
      faculty: { id: facultyId, name: "Software" },
      department: { id: departmentId, name: "Software Engineering" },
      level: input.level,
    }),
    departmentId,
    level: input.level,
    username: `perm${suffix}${input.level}`.slice(0, 30),
    fullName: "Permission Viewer",
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: "Engineering", faculty: "Software", department: "Software Engineering" },
    accountAgeHours: 72,
    interests: [],
    isUniversityStaff: Boolean(input.isUniversityAdmin),
    isUniversityAdmin: Boolean(input.isUniversityAdmin),
    isUniversityModerator: false,
    isOfficer: Boolean(input.officerScopePaths?.length),
    isOfficialStaff: Boolean(input.isOfficialStaff),
    officerScopePaths: input.officerScopePaths ?? [],
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
}

async function createUser(role: "UNIVERSITY_ADMIN" | "OFFICER", label: string) {
  const db = tenantDb(universityId);
  const user = await db.user.create({
    data: {
      universityId,
      email: `perm-${label}-${suffix}@perm-${suffix}.edu.ng`,
      username: `perm${label}${suffix}`.slice(0, 30),
      passwordHash: "not-a-real-hash",
      fullName: `Permission ${label}`,
      emailVerified: true,
      status: "VERIFIED",
      departmentNodeId: departmentId,
      level: 300,
      consentPolicyVersion: "2026-01-01",
      consentAcceptedAt: new Date(),
      onboardingCompletedAt: new Date(),
      verifiedAt: new Date(),
    },
    select: { id: true },
  });
  if (role === "UNIVERSITY_ADMIN") {
    await platformDb.roleAssignment.create({
      data: { userId: user.id, universityId, role: "UNIVERSITY_ADMIN" },
    });
  }
  return user.id;
}

beforeAll(async () => {
  const uni = await platformDb.university.create({
    data: {
      name: `Audience Permissions ${suffix}`,
      shortName: `AP${suffix.slice(0, 4).toUpperCase()}`,
      slug: `audience-permissions-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`perm-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  universityId = uni.id;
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
      parentId: college.id,
      parentPath: `${universityId}/${college.id}`,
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
      parentId: faculty.id,
      parentPath: `${universityId}/${college.id}/${faculty.id}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  collegeId = college.id;
  facultyId = faculty.id;
  departmentId = department.id;
  adminId = await createUser("UNIVERSITY_ADMIN", "admin");
  studentId = await createUser("OFFICER", "student");
  officerId = await createUser("OFFICER", "officer");
});

afterAll(async () => {
  // The append-only audit trail keeps its actor FK, so an audited account
  // cannot be deleted. Leave the uniquely suffixed fixture in place; CI uses a
  // fresh integration database and every test keys off its own suffix.
  const db = tenantDb(universityId);
  await db.post.deleteMany({ where: { universityId } });
  await db.event.deleteMany({ where: { universityId } });
});

describe("officer assignment", () => {
  it("assigns and removes a scoped officer with an audit reason", async () => {
    const assigned = await assignOfficer({
      actor: { id: adminId, universityId },
      targetUserId: officerId,
      nodeId: collegeId,
      reason: "Faculty officer for freshers",
    });
    expect(assigned.ok).toBe(true);
    const assignment = await platformDb.roleAssignment.findFirst({
      where: { userId: officerId, role: "OFFICER", scopeNodeId: collegeId },
      select: { id: true },
    });
    expect(assignment).not.toBeNull();

    const grantAudit = await platformDb.auditLog.findFirst({
      where: { action: "officer.assigned", targetId: assignment!.id },
      select: { metadata: true },
    });
    expect(grantAudit?.metadata).toMatchObject({ userId: officerId, nodeId: collegeId, role: "OFFICER" });

    await platformDb.session.create({
      data: {
        userId: officerId,
        universityId,
        tokenHash: `officer-session-${suffix}`,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const removed = await removeOfficer({
      actor: { id: adminId, universityId },
      assignmentId: assignment!.id,
      reason: "Role ended",
    });
    expect(removed.ok).toBe(true);
    expect(
      await platformDb.roleAssignment.findUnique({ where: { id: assignment!.id } }),
    ).toBeNull();
    const session = await platformDb.session.findFirst({
      where: { tokenHash: `officer-session-${suffix}` },
      select: { revokedAt: true },
    });
    expect(session?.revokedAt).not.toBeNull();
    expect(
      await platformDb.auditLog.findFirst({
        where: { action: "officer.removed", targetId: assignment!.id },
      }),
    ).not.toBeNull();
  });

  it("refuses an assignment by a student and by an admin of another university", async () => {
    const byStudent = await assignOfficer({
      actor: { id: studentId, universityId },
      targetUserId: studentId,
      nodeId: departmentId,
      reason: "Self appointment",
    });
    expect(byStudent.ok).toBe(false);
    expect(
      await platformDb.roleAssignment.findFirst({ where: { userId: studentId, role: "OFFICER" } }),
    ).toBeNull();

    const other = await platformDb.university.create({
      data: {
        name: `Audience Permissions Other ${suffix}`,
        shortName: `APO${suffix.slice(0, 3).toUpperCase()}`,
        slug: `audience-permissions-other-${suffix}`,
        status: "ACTIVE",
        matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
        studentEmailDomains: [`perm-other-${suffix}.edu.ng`],
      },
      select: { id: true },
    });
    const outsideAdmin = await platformDb.user.create({
      data: {
        universityId: other.id,
        email: `outside-admin-${suffix}@perm-other-${suffix}.edu.ng`,
        username: `outside${suffix}`.slice(0, 30),
        passwordHash: "not-a-real-hash",
        fullName: "Outside Admin",
        emailVerified: true,
        status: "VERIFIED",
      },
      select: { id: true },
    });
    await platformDb.roleAssignment.create({
      data: { userId: outsideAdmin.id, universityId: other.id, role: "UNIVERSITY_ADMIN" },
    });
    const byOutside = await assignOfficer({
      actor: { id: outsideAdmin.id, universityId: other.id },
      targetUserId: studentId,
      nodeId: departmentId,
      reason: "Cross-tenant attempt",
    });
    expect(byOutside.ok).toBe(false);

    await platformDb.user.deleteMany({ where: { id: outsideAdmin.id } });
    await platformDb.university.delete({ where: { id: other.id } });
  });
});

describe("forged and authorised advanced audiences", () => {
  it("rejects a student's advanced request with 403 and audits it before any write", async () => {
    const student = viewer({ userId: studentId, level: 300 });
    const before = await tenantDb(universityId).post.count({ where: { authorId: studentId } });
    await expect(
      createPost({
        viewer: student,
        type: "POST",
        body: "Forged advanced audience",
        audienceId: "",
        audience: { path: [universityId, collegeId], levels: [100, 200] },
      }),
    ).rejects.toMatchObject({ status: 403 });
    const after = await tenantDb(universityId).post.count({ where: { authorId: studentId } });
    expect(after).toBe(before);
    const audit = await platformDb.auditLog.findFirst({
      where: { action: "audience.violation", actorId: studentId },
      select: { metadata: true },
    });
    expect(audit?.metadata).toMatchObject({ surface: "post" });
  });

  it("lets an officer target the college's 100 level and only those students see it", async () => {
    const officer = viewer({
      userId: officerId,
      level: 300,
      officerScopePaths: [[universityId, collegeId]],
    });
    const created = await createPost({
      viewer: officer,
      type: "POST",
      body: `Freshers notice ${suffix}`,
      audienceId: "",
      audience: { path: [universityId, collegeId], levels: [100] },
    });
    const row = await tenantDb(universityId).post.findUnique({
      where: { id: created.id },
      select: { audiencePath: true, audienceLevels: true, audienceKind: true },
    });
    expect(row).toEqual({
      audiencePath: [universityId, collegeId],
      audienceLevels: [100],
      audienceKind: "CUSTOM",
    });
    expect(
      canSeePost(viewerPath(100), { audiencePath: row!.audiencePath, audienceLevels: row!.audienceLevels, audienceKind: "CUSTOM" }),
    ).toBe(true);
    expect(
      canSeePost(viewerPath(200), { audiencePath: row!.audiencePath, audienceLevels: row!.audienceLevels, audienceKind: "CUSTOM" }),
    ).toBe(false);

    const visibleTo100 = await tenantDb(universityId).post.findMany({
      where: { id: created.id, ...visiblePostAudienceFilter(viewerPath(100)) },
      select: { id: true },
    });
    const visibleTo200 = await tenantDb(universityId).post.findMany({
      where: { id: created.id, ...visiblePostAudienceFilter(viewerPath(200)) },
      select: { id: true },
    });
    expect(visibleTo100).toHaveLength(1);
    expect(visibleTo200).toHaveLength(0);
  });

  it("rejects an advanced event or announcement outside the actor's rights", async () => {
    const student = viewer({ userId: studentId, level: 300 });
    await expect(
      createEvent(student, {
        title: "Forged event",
        description: "Should not exist",
        category: "ACADEMIC",
        audienceKind: "CUSTOM",
        audiencePath: [universityId, collegeId],
        audienceLevels: [100],
        startsAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 90_000_000),
        venueName: "Main Auditorium",
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await tenantDb(universityId).event.count({ where: { title: "Forged event" } }),
    ).toBe(0);
  });

  it("enforces the separate 10-per-day budget for broad officer posts", async () => {
    // A fresh account keeps this budget independent of the earlier officer post.
    const budgetOfficerId = await createUser("OFFICER", "budget");
    const officer = viewer({
      userId: budgetOfficerId,
      level: 300,
      officerScopePaths: [[universityId, collegeId]],
    });
    for (let index = 0; index < 10; index += 1) {
      await createPost({
        viewer: officer,
        type: "POST",
        body: `Budget notice ${index} ${suffix}`,
        audienceId: "",
        audience: { path: [universityId, collegeId], levels: [400] },
      });
    }
    await expect(
      createPost({
        viewer: officer,
        type: "POST",
        body: `Budget notice 11 ${suffix}`,
        audienceId: "",
        audience: { path: [universityId, collegeId], levels: [400] },
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(
      await tenantDb(universityId).post.count({ where: { body: `Budget notice 11 ${suffix}` } }),
    ).toBe(0);
  });

  it("estimates reach with an indexed filtered count", async () => {
    const reach = await estimateAudienceReach({
      db: tenantDb(universityId),
      path: [universityId, collegeId],
      levels: [100],
    });
    expect(reach).toBe(0);
    await tenantDb(universityId).user.create({
      data: {
        universityId,
        email: `reach-100-${suffix}@perm-${suffix}.edu.ng`,
        username: `reach100${suffix}`.slice(0, 30),
        passwordHash: "not-a-real-hash",
        fullName: "Reach 100",
        emailVerified: true,
        status: "VERIFIED",
        departmentNodeId: departmentId,
        level: 100,
      },
    });
    expect(
      await estimateAudienceReach({
        db: tenantDb(universityId),
        path: [universityId, collegeId],
        levels: [100],
      }),
    ).toBe(1);
    expect(
      await estimateAudienceReach({
        db: tenantDb(universityId),
        path: [universityId, collegeId],
        levels: [200],
      }),
    ).toBe(0);
  });
});

function viewerPath(level: number) {
  return buildStudentPath({
    universityId,
    college: { id: collegeId, name: "Engineering" },
    faculty: { id: facultyId, name: "Software" },
    department: { id: departmentId, name: "Software Engineering" },
    level,
  });
}
