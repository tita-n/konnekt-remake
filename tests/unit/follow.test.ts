import { describe, expect, it } from "vitest";
import {
  canFollow,
  discoveryReasonLabel,
  DISCOVERY_CHIP_LABELS,
  DISCOVERY_CHIPS,
  FOLLOW_LIMITS,
  isDiscoverable,
} from "@/lib/domain/follow";

const base = {
  actorId: "a",
  targetId: "b",
  actorUniversityId: "u1",
  targetUniversityId: "u1",
  actorStatus: "VERIFIED",
  targetStatus: "VERIFIED",
  blockedEitherWay: false,
};

describe("follow rules", () => {
  it("allows a verified student in the same university to follow another", () => {
    expect(canFollow(base)).toEqual({ allowed: true });
  });

  it("refuses self-follow", () => {
    expect(canFollow({ ...base, targetId: "a" })).toEqual({ allowed: false, reason: "self" });
  });

  it("refuses a cross-university follow even with valid ids", () => {
    expect(canFollow({ ...base, targetUniversityId: "u2" })).toEqual({
      allowed: false,
      reason: "tenant",
    });
  });

  it("refuses inactive accounts in either direction", () => {
    expect(canFollow({ ...base, actorStatus: "SUSPENDED" })).toEqual({
      allowed: false,
      reason: "inactive",
    });
    expect(canFollow({ ...base, targetStatus: "PENDING" })).toEqual({
      allowed: false,
      reason: "inactive",
    });
  });

  it("treats a block in either direction as a hard stop", () => {
    expect(canFollow({ ...base, blockedEitherWay: true })).toEqual({
      allowed: false,
      reason: "blocked",
    });
  });

  it("only lets verified, active and discoverable students into discovery", () => {
    expect(isDiscoverable({ status: "VERIFIED", discoverable: true })).toBe(true);
    expect(isDiscoverable({ status: "ALUMNI", discoverable: true })).toBe(true);
    expect(isDiscoverable({ status: "VERIFIED", discoverable: false })).toBe(false);
    expect(isDiscoverable({ status: "SUSPENDED", discoverable: true })).toBe(false);
    expect(isDiscoverable({ status: "PENDING", discoverable: true })).toBe(false);
  });

  it("states a discovery reason without inventing a statistic", () => {
    expect(discoveryReasonLabel({ kind: "communities", count: 3 })).toBe("3 shared communities");
    expect(discoveryReasonLabel({ kind: "communities", count: 1 })).toBe("1 shared community");
    expect(discoveryReasonLabel({ kind: "interests", count: 2 })).toBe("2 shared interests");
    expect(discoveryReasonLabel({ kind: "department", count: 0 })).toBe("Same department");
    expect(discoveryReasonLabel({ kind: "level", count: 0 })).toBe("In your level");
    expect(discoveryReasonLabel({ kind: "new", count: 0 })).toBe("New on campus");
    expect(discoveryReasonLabel({ kind: "search", count: 0 })).toBe("Found by search");
  });

  it("exposes one label for every chip and keeps the follow budget fixed", () => {
    for (const chip of DISCOVERY_CHIPS) expect(DISCOVERY_CHIP_LABELS[chip].length).toBeGreaterThan(0);
    expect(FOLLOW_LIMITS.daily).toBe(100);
    expect(FOLLOW_LIMITS.dailyYoung).toBe(20);
  });
});
