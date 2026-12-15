import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCode,
  generateTotpSecret,
  normalizeRecoveryCode,
  totpAt,
  totpUri,
  verifyTotp,
} from "@/lib/auth/totp";
import {
  mfaIsFresh,
  mfaRequiredForRoles,
  MFA_STEP_UP_MINUTES,
  safeNextPath,
} from "@/lib/domain/mfa";
import { deriveBoxKey, openSecretWithKey, sealSecretWithKey } from "@/lib/security/secret-box-core";

// RFC 6238 Appendix B: ASCII secret "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP", () => {
  it("matches the RFC 6238 SHA-1 test vectors", () => {
    expect(base32Decode(RFC_SECRET).toString("ascii")).toBe("12345678901234567890");
    // 8-digit vectors truncated to the 6 digits authenticator apps use.
    expect(totpAt(RFC_SECRET, 59_000, 8)).toBe("94287082");
    expect(totpAt(RFC_SECRET, 59_000)).toBe("287082");
    expect(totpAt(RFC_SECRET, 1_111_111_109_000, 8)).toBe("07081804");
    expect(totpAt(RFC_SECRET, 1_234_567_890_000, 8)).toBe("89005924");
    expect(totpAt(RFC_SECRET, 2_000_000_000_000, 8)).toBe("69279037");
  });

  it("accepts the previous/next step for clock drift and nothing older", () => {
    const now = 1_700_000_000_000;
    const current = totpAt(RFC_SECRET, now);
    expect(verifyTotp(RFC_SECRET, current, { at: now })).toBe(true);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now - 30_000), { at: now })).toBe(true);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now + 30_000), { at: now })).toBe(true);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, now - 90_000), { at: now })).toBe(false);
  });

  it("rejects malformed and wrong codes", () => {
    expect(verifyTotp(RFC_SECRET, "12345")).toBe(false);
    expect(verifyTotp(RFC_SECRET, "abcdef")).toBe(false);
    expect(verifyTotp(RFC_SECRET, "000000", { at: 59_000 })).toBe(false);
    expect(verifyTotp(RFC_SECRET, "", { at: 59_000 })).toBe(false);
  });

  it("generates a 160-bit base32 secret and an otpauth URI", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const uri = totpUri({ secret, account: "admin@example.org" });
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain("issuer=Konnekt");
    expect(uri).toContain("digits=6");
    expect(uri).toContain("period=30");
  });
});

describe("recovery codes", () => {
  it("are grouped, unambiguous and accepted case/dash-insensitively", () => {
    for (let i = 0; i < 50; i += 1) {
      const code = generateRecoveryCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(normalizeRecoveryCode(code.toLowerCase().replace("-", " "))).toHaveLength(8);
    }
  });
});

describe("MFA rules", () => {
  it("requires MFA for all four admin roles only on their own scope", () => {
    expect(mfaRequiredForRoles([{ role: "PLATFORM_ADMIN", universityId: null }])).toBe(true);
    expect(mfaRequiredForRoles([{ role: "UNIVERSITY_ADMIN", universityId: "u1" }], "u1")).toBe(true);
    expect(mfaRequiredForRoles([{ role: "REVIEWER", universityId: "u1" }], "u2")).toBe(false);
    expect(mfaRequiredForRoles([{ role: "MODERATOR", universityId: "u1" }], "u1")).toBe(true);
    expect(mfaRequiredForRoles([{ role: "OFFICER", universityId: "u1" }], "u1")).toBe(false);
    expect(mfaRequiredForRoles([{ role: "STUDENT", universityId: null }])).toBe(false);
    // A university admin grant never satisfies the platform-admin rule.
    expect(mfaRequiredForRoles([{ role: "PLATFORM_ADMIN", universityId: "u1" }], "u1")).toBe(false);
  });

  it("expires step-up freshness and rejects future timestamps", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(mfaIsFresh(null, now, MFA_STEP_UP_MINUTES)).toBe(false);
    expect(mfaIsFresh(new Date(now.getTime() - 5 * 60_000), now, MFA_STEP_UP_MINUTES)).toBe(true);
    expect(mfaIsFresh(new Date(now.getTime() - 11 * 60_000), now, MFA_STEP_UP_MINUTES)).toBe(false);
    expect(mfaIsFresh(new Date(now.getTime() + 5 * 60_000), now, MFA_STEP_UP_MINUTES)).toBe(false);
  });

  it("keeps post-MFA redirects local", () => {
    expect(safeNextPath("/admin/students", "/")).toBe("/admin/students");
    expect(safeNextPath("https://evil.example", "/")).toBe("/");
    expect(safeNextPath("//evil.example", "/")).toBe("/");
    expect(safeNextPath("/\\evil.example", "/")).toBe("/");
    expect(safeNextPath(null, "/platform")).toBe("/platform");
  });
});

describe("secret box", () => {
  it("round-trips the TOTP seed and refuses tampering or a wrong key", () => {
    const key = deriveBoxKey("a".repeat(32));
    const sealed = sealSecretWithKey("JBSWY3DPEHPK3PXP", key);
    expect(sealed).not.toContain("JBSWY3DPEHPK3PXP");
    expect(openSecretWithKey(sealed, key)).toBe("JBSWY3DPEHPK3PXP");
    expect(openSecretWithKey(sealed, deriveBoxKey("b".repeat(32)))).toBeNull();
    const parts = sealed.split(".");
    parts[3] = `${parts[3]}x`;
    expect(openSecretWithKey(parts.join("."), key)).toBeNull();
  });
});
