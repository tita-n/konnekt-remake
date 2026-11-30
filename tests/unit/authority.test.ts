import { describe, expect, it } from "vitest";
import { canChangeAccount, canGrantRole, isLastPlatformAdmin } from "@/lib/domain/authority";

const platform = [{ role: "PLATFORM_ADMIN", universityId: null }];
const uniAdmin = [{ role: "UNIVERSITY_ADMIN", universityId: "u1" }];
const moderator = [{ role: "MODERATOR", universityId: "u1" }];
const reviewer = [{ role: "REVIEWER", universityId: "u1" }];
const student = [{ role: "STUDENT", universityId: "u1" }];

function change(actorRoles: { role: string; universityId: string | null }[], targetRoles: typeof actorRoles) {
  return canChangeAccount({
    actorId: "actor",
    actorRoles,
    actorUniversityId: "u1",
    targetId: "target",
    targetRoles,
    targetUniversityId: "u1",
  });
}

describe("admin hierarchy", () => {
  it("allows only strictly higher ranks", () => {
    expect(change(platform, uniAdmin).allowed).toBe(true);
    expect(change(uniAdmin, moderator).allowed).toBe(true);
    expect(change(moderator, reviewer).allowed).toBe(false);
    expect(change(uniAdmin, uniAdmin).allowed).toBe(false);
    expect(change(reviewer, student).allowed).toBe(true);
    expect(change(student, moderator).allowed).toBe(false);
  });

  it("never lets anyone change themselves", () => {
    expect(
      canChangeAccount({
        actorId: "same",
        actorRoles: platform,
        actorUniversityId: "u1",
        targetId: "same",
        targetRoles: student,
        targetUniversityId: "u1",
      }).allowed,
    ).toBe(false);
  });

  it("keeps university admins inside their tenant", () => {
    const cross = canChangeAccount({
      actorId: "actor",
      actorRoles: uniAdmin,
      actorUniversityId: "u1",
      targetId: "target",
      targetRoles: student,
      targetUniversityId: "u2",
    });
    expect(cross.allowed).toBe(false);
  });

  it("does not let a university admin grant their own rank or platform admin", () => {
    expect(
      canGrantRole({
        actorRoles: uniAdmin,
        actorUniversityId: "u1",
        role: "UNIVERSITY_ADMIN",
        roleUniversityId: "u1",
      }).allowed,
    ).toBe(false);
    expect(
      canGrantRole({
        actorRoles: uniAdmin,
        actorUniversityId: "u1",
        role: "PLATFORM_ADMIN",
        roleUniversityId: null,
      }).allowed,
    ).toBe(false);
    expect(
      canGrantRole({
        actorRoles: uniAdmin,
        actorUniversityId: "u1",
        role: "MODERATOR",
        roleUniversityId: "u1",
      }).allowed,
    ).toBe(true);
  });

  it("detects the last active platform admin", () => {
    expect(isLastPlatformAdmin([{ userId: "a", active: true }], "a")).toBe(true);
    expect(
      isLastPlatformAdmin(
        [
          { userId: "a", active: true },
          { userId: "b", active: true },
        ],
        "a",
      ),
    ).toBe(false);
    expect(
      isLastPlatformAdmin(
        [
          { userId: "a", active: true },
          { userId: "b", active: false },
        ],
        "a",
      ),
    ).toBe(true);
  });
});
