import { describe, expect, it } from "vitest";
import { pushControlsVisible, pushSectionVisible } from "@/lib/domain/push-capability";

describe("push capability gating", () => {
  it("shows nothing when push is not configured", () => {
    expect(pushSectionVisible(false)).toBe(false);
    expect(pushControlsVisible(false, "ready")).toBe(false);
    expect(pushControlsVisible(false, null)).toBe(false);
  });

  it("hides setup/test controls for unsupported or blocked browsers", () => {
    expect(pushSectionVisible(true)).toBe(true);
    expect(pushControlsVisible(true, null)).toBe(true);
    expect(pushControlsVisible(true, "needs-permission")).toBe(true);
    expect(pushControlsVisible(true, "ready")).toBe(true);
    expect(pushControlsVisible(true, "unsupported")).toBe(false);
    expect(pushControlsVisible(true, "denied")).toBe(false);
    expect(pushControlsVisible(true, "ios-needs-install")).toBe(false);
  });
});
