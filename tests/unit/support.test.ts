import { describe, expect, it } from "vitest";
import { SUPPORT_CATEGORIES, SUPPORT_STATUS_LABELS } from "@/lib/domain/support";
import { parseSupportInput } from "@/lib/services/support";

const valid = { email: "student@example.com", category: "account", description: "I cannot sign in after resetting my password." };

describe("support input", () => {
  it("accepts a complete request", () => {
    expect(parseSupportInput(valid)).toEqual({ ok: true, ...valid });
  });

  it("rejects a bad email, unknown category and short description", () => {
    expect(parseSupportInput({ ...valid, email: "not-an-email" })).toMatchObject({ ok: false });
    expect(parseSupportInput({ ...valid, category: "campus-voice" })).toMatchObject({ ok: false });
    expect(parseSupportInput({ ...valid, description: "help" })).toMatchObject({ ok: false });
    expect(parseSupportInput({ ...valid, description: "x".repeat(4001) })).toMatchObject({ ok: false });
  });

  it("trims the description and keeps every category addressable", () => {
    const parsed = parseSupportInput({ ...valid, description: "  something broke today  " });
    expect(parsed).toMatchObject({ ok: true, description: "something broke today" });
    for (const category of SUPPORT_CATEGORIES) {
      expect(parseSupportInput({ ...valid, category })).toMatchObject({ ok: true });
      expect(SUPPORT_STATUS_LABELS).toBeTruthy();
    }
  });
});
