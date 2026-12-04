import { describe, expect, it } from "vitest";
import { buildStudentPath } from "@/lib/domain/academic";
import { audienceTargeting, type AudienceActor } from "@/lib/domain/audience-permissions";

const UNI = "uni_nova";
const OTHER_UNI = "uni_other";
const COLLEGE = "college_eng";
const FACULTY = "faculty_soft";
const DEPT = "dept_swe";
const OTHER_DEPT = "dept_civil";

const viewerPath = buildStudentPath({
  universityId: UNI,
  college: { id: COLLEGE, name: "Engineering" },
  faculty: { id: FACULTY, name: "Software" },
  department: { id: DEPT, name: "Software Engineering" },
  level: 300,
});

function actor(overrides: Partial<AudienceActor> = {}): AudienceActor {
  return {
    viewerPath,
    isPlatformAdmin: false,
    isUniversityAdmin: false,
    isOfficialStaff: false,
    officerScopePaths: [],
    ...overrides,
  };
}

const student = actor();
const collegeOfficer = actor({ officerScopePaths: [[UNI, COLLEGE]] });
const departmentOfficer = actor({ officerScopePaths: [[UNI, COLLEGE, FACULTY, DEPT]] });
const universityAdmin = actor({ isUniversityAdmin: true });
const platformAdmin = actor({ isPlatformAdmin: true });

describe("students", () => {
  it("keeps exactly the four presets and nothing else", () => {
    expect(audienceTargeting(student, { path: ["PUBLIC"], levels: [] })).toEqual({ allowed: true, advanced: false });
    expect(audienceTargeting(student, { path: [UNI, COLLEGE], levels: [] })).toEqual({ allowed: true, advanced: false });
    expect(audienceTargeting(student, { path: [UNI, COLLEGE, FACULTY], levels: [] })).toEqual({ allowed: true, advanced: false });
    expect(audienceTargeting(student, { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [] })).toEqual({
      allowed: true,
      advanced: false,
    });
    expect(
      audienceTargeting(student, { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [300] }),
    ).toEqual({ allowed: true, advanced: false });
  });

  it("rejects any other levels or scope, with a code the server audits", () => {
    expect(audienceTargeting(student, { path: [UNI, COLLEGE], levels: [100] })).toMatchObject({
      allowed: false,
      code: "not_allowed",
    });
    expect(
      audienceTargeting(student, { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [200] }),
    ).toMatchObject({ allowed: false, code: "not_allowed" });
    expect(audienceTargeting(student, { path: [UNI, OTHER_DEPT], levels: [] })).toMatchObject({
      allowed: false,
      code: "not_allowed",
    });
    expect(audienceTargeting(student, { path: [OTHER_UNI], levels: [300] })).toMatchObject({
      allowed: false,
      code: "invalid_scope",
    });
  });
});

describe("officers", () => {
  it("may target their node and every descendant with any level set", () => {
    expect(audienceTargeting(collegeOfficer, { path: [UNI, COLLEGE], levels: [100, 200] })).toEqual({
      allowed: true,
      advanced: true,
    });
    expect(
      audienceTargeting(collegeOfficer, { path: [UNI, COLLEGE, FACULTY], levels: [100] }),
    ).toMatchObject({ allowed: true, advanced: true });
    expect(
      audienceTargeting(collegeOfficer, { path: [UNI, COLLEGE, FACULTY, DEPT], levels: [200, 300] }),
    ).toMatchObject({ allowed: true, advanced: true });
  });

  it("cannot reach outside the assigned node or above it", () => {
    expect(audienceTargeting(collegeOfficer, { path: [UNI, OTHER_DEPT], levels: [] })).toMatchObject({
      allowed: false,
      code: "outside_scope",
    });
    expect(audienceTargeting(collegeOfficer, { path: ["PUBLIC"], levels: [100] })).toMatchObject({
      allowed: false,
      code: "outside_scope",
    });
    expect(audienceTargeting(departmentOfficer, { path: [UNI, COLLEGE], levels: [100] })).toMatchObject({
      allowed: false,
      code: "outside_scope",
    });
  });

  it("still has the everyday presets", () => {
    expect(audienceTargeting(departmentOfficer, { path: ["PUBLIC"], levels: [] })).toMatchObject({
      allowed: true,
      advanced: false,
    });
  });
});

describe("admins and official staff", () => {
  it("lets a university admin target any node in their university only", () => {
    expect(audienceTargeting(universityAdmin, { path: ["PUBLIC"], levels: [100] })).toMatchObject({ allowed: true });
    expect(audienceTargeting(universityAdmin, { path: [UNI, OTHER_DEPT], levels: [400] })).toMatchObject({
      allowed: true,
      advanced: true,
    });
    // A university scope is the ["PUBLIC"] token, so a bare foreign id is
    // rejected as a malformed scope before any tenant comparison.
    expect(audienceTargeting(universityAdmin, { path: [OTHER_UNI], levels: [100] })).toMatchObject({
      allowed: false,
      code: "invalid_scope",
    });
  });

  it("gives official staff advanced events and announcements, never posts", () => {
    const staff = actor({ isOfficialStaff: true });
    expect(audienceTargeting(staff, { path: [UNI, COLLEGE], levels: [100] }, { surface: "announcement" })).toMatchObject({
      allowed: true,
      advanced: true,
    });
    expect(audienceTargeting(staff, { path: [UNI, COLLEGE], levels: [100] }, { surface: "event" })).toMatchObject({
      allowed: true,
      advanced: true,
    });
    expect(audienceTargeting(staff, { path: [UNI, COLLEGE], levels: [100] }, { surface: "post" })).toMatchObject({
      allowed: false,
    });
  });

  it("lets a platform admin target any node", () => {
    expect(audienceTargeting(platformAdmin, { path: [OTHER_UNI, COLLEGE], levels: [100] })).toMatchObject({
      allowed: true,
      advanced: true,
    });
  });
});

describe("input validation", () => {
  it("rejects malformed scopes and levels that do not exist there", () => {
    expect(audienceTargeting(universityAdmin, { path: [], levels: [] })).toMatchObject({ code: "invalid_scope" });
    expect(audienceTargeting(universityAdmin, { path: ["PUBLIC", DEPT], levels: [] })).toMatchObject({
      code: "invalid_scope",
    });
    expect(
      audienceTargeting(universityAdmin, { path: [UNI, COLLEGE], levels: [900] }, { allowedLevels: [100, 200] }),
    ).toMatchObject({ code: "level_not_available" });
  });
});
