import { describe, expect, it } from "vitest";
import {
  FEATURE_KEYS,
  normaliseBanner,
  normaliseCap,
  parseFeatureFlags,
  resolveWriteBlock,
  signupCapReached,
} from "@/lib/domain/brakes";

describe("pilot brakes", () => {
  it("blocks every feature write when its switch is off", () => {
    for (const kind of ["post", "comment", "message", "event", "upload", "notification", "push", "signup"] as const) {
      const block = resolveWriteBlock(kind, { readOnly: false, global: { [featureFor(kind)]: false } });
      expect(block?.code).toBe("feature_off");
      expect(block?.message.length).toBeGreaterThan(10);
    }
  });

  it("lets the university switch turn a feature off without touching others", () => {
    expect(resolveWriteBlock("message", { readOnly: false, global: {}, university: { messaging: false } })?.feature).toBe(
      "messaging",
    );
    expect(resolveWriteBlock("post", { readOnly: false, global: {}, university: { messaging: false } })).toBeNull();
  });

  it("blocks all writes in read-only mode except auth, export, deletion, appeals and support", () => {
    for (const kind of ["post", "comment", "message", "event", "upload", "notification", "push", "signup"] as const) {
      expect(resolveWriteBlock(kind, { readOnly: true, global: {} })?.code).toBe("read_only");
    }
    for (const kind of ["auth", "export", "deletion", "appeal", "support"] as const) {
      expect(resolveWriteBlock(kind, { readOnly: true, global: {} })).toBeNull();
    }
  });

  it("gives global read-only precedence over an individual switch", () => {
    const block = resolveWriteBlock("post", { readOnly: true, global: { posting: false } });
    expect(block?.code).toBe("read_only");
  });

  it("treats a missing flag as enabled and ignores unknown keys", () => {
    expect(resolveWriteBlock("post", { readOnly: false, global: {} })).toBeNull();
    expect(parseFeatureFlags({ posting: false, campusVoice: false, junk: "x" })).toEqual({ posting: false });
    expect(parseFeatureFlags(null)).toEqual({});
    expect(FEATURE_KEYS).toHaveLength(8);
  });

  it("validates the cap and banner inputs", () => {
    expect(signupCapReached(500, 500)).toBe(true);
    expect(signupCapReached(499, 500)).toBe(false);
    expect(normaliseCap("500")).toBe(500);
    expect(normaliseCap("0")).toBeNull();
    expect(normaliseCap("abc")).toBeNull();
    expect(normaliseBanner({ message: "  Maintenance  ", severity: "WARNING" })).toEqual({
      message: "Maintenance",
      severity: "WARNING",
    });
    expect(normaliseBanner({ message: "", severity: "nonsense" })).toEqual({ message: null, severity: "INFO" });
  });
});

function featureFor(kind: string) {
  return (
    {
      post: "posting",
      comment: "comments",
      message: "messaging",
      event: "events",
      upload: "uploads",
      notification: "notifications",
      push: "push",
      signup: "signups",
    } as const
  )[kind as "post"];
}
