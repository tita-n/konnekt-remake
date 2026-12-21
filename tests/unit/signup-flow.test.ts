import { describe, expect, it } from "vitest";
import {
  draftBelongsToUniversity,
  effectiveStep,
  guardSignupRoute,
  proofPath,
  stepForMethod,
  type SignupDraftState,
  type SignupMethod,
  type SignupStep,
} from "../../src/lib/domain/signup-flow";

const SLUG = "nova-university";
const UNIVERSITY = "uni-nova";

function draft(overrides: Partial<SignupDraftState> = {}): SignupDraftState {
  return {
    universityId: UNIVERSITY,
    method: "ID_CARD",
    step: "ID_CARD",
    requestId: "req-123",
    studentEmail: null,
    studentEmailVerifiedAt: null,
    idImageRef: null,
    vouchId: null,
    pendingEmail: null,
    ...overrides,
  };
}

describe("signup flow state machine", () => {
  it("maps each verification method to its proof step and path", () => {
    expect(stepForMethod("STUDENT_EMAIL")).toBe("STUDENT_EMAIL");
    expect(stepForMethod("ID_CARD")).toBe("ID_CARD");
    expect(stepForMethod("VOUCH")).toBe("VOUCH");
    expect(proofPath(SLUG, "STUDENT_EMAIL")).toBe(`/signup/${SLUG}/email`);
    expect(proofPath(SLUG, "ID_CARD")).toBe(`/signup/${SLUG}/id`);
    expect(proofPath(SLUG, "VOUCH")).toBe(`/signup/${SLUG}/vouch`);
  });

  it("restarts a missing or expired draft at the method choice, never a dead end", () => {
    expect(guardSignupRoute({ route: "account", slug: SLUG, universityId: UNIVERSITY, draft: null })).toEqual({
      action: "redirect",
      to: `/signup/${SLUG}?notice=expired`,
      reason: "expired",
    });
    expect(
      guardSignupRoute({
        route: "verify",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ universityId: "other" }),
      }),
    ).toEqual({ action: "redirect", to: `/signup/${SLUG}?notice=expired`, reason: "expired" });
  });

  it("never sends an ID-card or vouch draft to the student email step", () => {
    const methods: SignupMethod[] = ["ID_CARD", "VOUCH"];
    const steps: SignupStep[] = [
      "METHOD",
      "STUDENT_EMAIL",
      "ID_CARD",
      "VOUCH",
      "ACCOUNT",
      "VERIFY_EMAIL",
    ];
    for (const method of methods) {
      for (const step of steps) {
        const result = guardSignupRoute({
          route: "account",
          slug: SLUG,
          universityId: UNIVERSITY,
          draft: draft({ method, step, pendingEmail: "student@example.com" }),
        });
        if (result.action === "redirect") {
          expect(result.to).not.toContain("/email");
        }
      }
    }
  });

  it("sends an incomplete ID card grant back to the ID page with its method intact", () => {
    expect(
      guardSignupRoute({
        route: "account",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ method: "ID_CARD", step: "ID_CARD" }),
      }),
    ).toEqual({ action: "redirect", to: `/signup/${SLUG}/id`, reason: "proof" });
    expect(
      guardSignupRoute({
        route: "account",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ method: "ID_CARD", step: "ACCOUNT", idImageRef: null }),
      }),
    ).toEqual({ action: "redirect", to: `/signup/${SLUG}/id`, reason: "proof" });
  });

  it("allows the account step only after the method proof is present", () => {
    expect(
      guardSignupRoute({
        route: "account",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ method: "ID_CARD", step: "ACCOUNT", idImageRef: "verification/id" }),
      }),
    ).toEqual({ action: "allow" });
    expect(
      guardSignupRoute({
        route: "account",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ method: "VOUCH", step: "ACCOUNT", vouchId: "voucher-1" }),
      }),
    ).toEqual({ action: "allow" });
    expect(
      guardSignupRoute({
        route: "account",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({
          method: "STUDENT_EMAIL",
          step: "ACCOUNT",
          studentEmail: "ada@student.nova.edu.ng",
          studentEmailVerifiedAt: new Date(),
        }),
      }),
    ).toEqual({ action: "allow" });
  });

  it("keeps student email drafts on their proof step until the code is verified", () => {
    const pending = draft({
      method: "STUDENT_EMAIL",
      step: "STUDENT_EMAIL",
      studentEmail: "ada@student.nova.edu.ng",
    });
    expect(
      guardSignupRoute({ route: "account", slug: SLUG, universityId: UNIVERSITY, draft: pending }),
    ).toEqual({ action: "redirect", to: `/signup/${SLUG}/email`, reason: "proof" });
    expect(
      guardSignupRoute({
        route: "account",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: { ...pending, step: "ACCOUNT", studentEmailVerifiedAt: new Date() },
      }),
    ).toEqual({ action: "allow" });
  });

  it("guards the account email confirmation step", () => {
    expect(
      guardSignupRoute({
        route: "verify",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ method: "ID_CARD", step: "ACCOUNT", idImageRef: "verification/id", pendingEmail: "x@example.com" }),
      }),
    ).toEqual({ action: "redirect", to: `/signup/${SLUG}/account`, reason: "account" });
    expect(
      guardSignupRoute({
        route: "verify",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({ method: "ID_CARD", step: "VERIFY_EMAIL", idImageRef: "verification/id" }),
      }),
    ).toEqual({ action: "redirect", to: `/signup/${SLUG}/account`, reason: "account" });
    expect(
      guardSignupRoute({
        route: "verify",
        slug: SLUG,
        universityId: UNIVERSITY,
        draft: draft({
          method: "ID_CARD",
          step: "VERIFY_EMAIL",
          idImageRef: "verification/id",
          pendingEmail: "x@example.com",
        }),
      }),
    ).toEqual({ action: "allow" });
  });

  it("recognises drafts created before explicit steps without stranding them", () => {
    const legacyId = draft({ method: "ID_CARD", step: "METHOD", idImageRef: "verification/id" });
    expect(effectiveStep(legacyId)).toBe("ACCOUNT");
    expect(guardSignupRoute({ route: "account", slug: SLUG, universityId: UNIVERSITY, draft: legacyId })).toEqual({
      action: "allow",
    });
    const fresh = draft({ method: "VOUCH", step: "METHOD", vouchId: null });
    expect(effectiveStep(fresh)).toBe("METHOD");
    expect(guardSignupRoute({ route: "account", slug: SLUG, universityId: UNIVERSITY, draft: fresh })).toEqual({
      action: "redirect",
      to: `/signup/${SLUG}?notice=expired`,
      reason: "expired",
    });
  });

  it("checks the university boundary before reading the flow", () => {
    expect(draftBelongsToUniversity(draft(), UNIVERSITY)).toBe(true);
    expect(draftBelongsToUniversity(draft({ universityId: "other" }), UNIVERSITY)).toBe(false);
    expect(draftBelongsToUniversity(null, UNIVERSITY)).toBe(false);
  });
});
