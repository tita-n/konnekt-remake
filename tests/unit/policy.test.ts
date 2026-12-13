import { describe, expect, it } from "vitest";
import { describePolicyChange, isPolicyVersion, needsPolicyAcceptance } from "@/lib/domain/policy";

describe("policy versions", () => {
  it("accepts only YYYY-MM-DD", () => {
    expect(isPolicyVersion("2026-12-10")).toBe(true);
    expect(isPolicyVersion("10/12/2026")).toBe(false);
    expect(isPolicyVersion("2026-13-40")).toBe(true);
    expect(isPolicyVersion(null)).toBe(false);
  });

  it("asks when the accepted version differs", () => {
    expect(needsPolicyAcceptance("2026-01-01", "2026-12-10")).toBe(true);
    expect(needsPolicyAcceptance("2026-12-10", "2026-12-10")).toBe(false);
  });

  it("asks a legacy account with no recorded acceptance exactly once", () => {
    expect(needsPolicyAcceptance(null, "2026-12-10")).toBe(true);
    expect(describePolicyChange(null, "2026-12-10")).toContain("no record");
  });

  it("does not lock anyone out when the campus has no version", () => {
    expect(needsPolicyAcceptance("2026-01-01", null)).toBe(false);
  });

  it("explains the change in one sentence", () => {
    expect(describePolicyChange("2026-01-01", "2026-12-10")).toBe(
      "You accepted version 2026-01-01. The current version is 2026-12-10.",
    );
  });
});
