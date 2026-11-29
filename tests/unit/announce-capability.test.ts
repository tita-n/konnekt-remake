import { describe, expect, it } from "vitest";
import { canAnnounce } from "@/lib/auth/capabilities";

function user(roles: Array<{ role: string; universityId: string | null }>) {
  return { universityId: "uni-a", roles } as never;
}

describe("Create sheet announcement capability", () => {
  it("shows the option to assigned official-account staff", () => {
    expect(canAnnounce(user([]), true)).toBe(true);
  });

  it("shows the option to university and platform admins", () => {
    expect(canAnnounce(user([{ role: "UNIVERSITY_ADMIN", universityId: "uni-a" }]), false)).toBe(true);
    expect(canAnnounce(user([{ role: "PLATFORM_ADMIN", universityId: null }]), false)).toBe(true);
  });

  it("does not show it for a bare official, moderator or student role", () => {
    expect(canAnnounce(user([{ role: "OFFICIAL", universityId: "uni-a" }]), false)).toBe(false);
    expect(canAnnounce(user([{ role: "MODERATOR", universityId: "uni-a" }]), false)).toBe(false);
    expect(canAnnounce(user([]), false)).toBe(false);
  });

  it("does not let another university's admin assignment through", () => {
    expect(canAnnounce(user([{ role: "UNIVERSITY_ADMIN", universityId: "uni-b" }]), false)).toBe(false);
  });
});
