import { describe, expect, it } from "vitest";
import {
  assertCreationAllowed,
  clampWaitHours,
  createSheetWaitLabel,
  creationUnlocksAt,
  getCreationWaitState,
  isCreationWaitExempt,
} from "@/lib/domain/creation-wait";

const policy = { newAccountWaitHours: 24, exemptStaff: true };
const createdAt = new Date("2026-12-20T08:14:00.000Z"); // 09:14 Africa/Lagos

describe("creation wait domain", () => {
  it("clamps hours to the 0–72 range and defaults invalid values to 24", () => {
    expect(clampWaitHours(-5)).toBe(0);
    expect(clampWaitHours(200)).toBe(72);
    expect(clampWaitHours(Number.NaN)).toBe(24);
    expect(clampWaitHours(undefined)).toBe(24);
    expect(clampWaitHours(1.6)).toBe(2);
  });

  it("locks a new student for the configured hours and unlocks at the exact instant", () => {
    const now = new Date("2026-12-20T09:00:00.000Z");
    const state = getCreationWaitState({
      policy,
      subject: { createdAt, isExemptStaff: false, reviewerVerified: false },
      timeZone: "Africa/Lagos",
      now,
      kind: "community",
    });
    expect(state.locked).toBe(true);
    expect(state.unlocksAt).toBe("2026-12-21T08:14:00.000Z");
    expect(state.message).toBe("You can create communities from tomorrow at 9:14 AM.");
  });

  it("uses today/on-date wording and the university timezone", () => {
    const now = new Date("2026-12-20T22:00:00.000Z");
    const laterToday = getCreationWaitState({
      policy: { newAccountWaitHours: 1, exemptStaff: true },
      subject: { createdAt: new Date("2026-12-20T21:30:00.000Z"), isExemptStaff: false, reviewerVerified: false },
      timeZone: "Africa/Lagos",
      now: new Date("2026-12-20T22:00:00.000Z"),
      kind: "event",
    });
    expect(laterToday.message).toBe("You can create events from today at 11:30 PM.");
    const laterDate = getCreationWaitState({
      policy: { newAccountWaitHours: 48, exemptStaff: true },
      subject: { createdAt: new Date("2026-12-20T20:00:00.000Z"), isExemptStaff: false, reviewerVerified: false },
      timeZone: "Africa/Lagos",
      now,
      kind: "event",
    });
    expect(laterDate.message).toContain("on December 22 at");
  });

  it("unlocks immediately when the university sets zero hours", () => {
    const unlocks = creationUnlocksAt(
      { newAccountWaitHours: 0, exemptStaff: true },
      { createdAt, isExemptStaff: false, reviewerVerified: false },
    );
    expect(unlocks).toBeNull();
  });

  it("exempts staff roles and reviewer-verified accounts only when exemptStaff is on", () => {
    const subject = { createdAt, isExemptStaff: true, reviewerVerified: false };
    expect(isCreationWaitExempt(policy, subject)).toBe(true);
    expect(isCreationWaitExempt({ ...policy, exemptStaff: false }, subject)).toBe(false);
    expect(
      isCreationWaitExempt(policy, { createdAt, isExemptStaff: false, reviewerVerified: true }),
    ).toBe(true);
    expect(
      assertCreationAllowed({
        policy: { ...policy, exemptStaff: false },
        subject,
        timeZone: "Africa/Lagos",
        kind: "community",
        now: new Date("2026-12-20T09:00:00.000Z"),
      }),
    ).toEqual(new Date("2026-12-21T08:14:00.000Z"));
  });

  it("returns null once the window passes", () => {
    expect(
      assertCreationAllowed({
        policy,
        subject: { createdAt, isExemptStaff: false, reviewerVerified: false },
        timeZone: "Africa/Lagos",
        kind: "event",
        now: new Date("2026-12-21T08:14:00.000Z"),
      }),
    ).toBeNull();
  });

  it("formats the Create sheet label with the same exact time", () => {
    expect(createSheetWaitLabel("2026-12-21T08:14:00.000Z", "Africa/Lagos", new Date("2026-12-20T09:00:00.000Z"))).toBe(
      "You can create communities and events from tomorrow at 9:14 AM.",
    );
  });
});
