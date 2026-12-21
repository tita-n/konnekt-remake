/**
 * The signup flow is an explicit state machine. Every page asks this module
 * where the draft is allowed to go next, so a missing step can restart at the
 * method choice instead of bouncing between proof pages.
 */
export type SignupMethod = "STUDENT_EMAIL" | "ID_CARD" | "VOUCH";
export type SignupStep = "METHOD" | "STUDENT_EMAIL" | "ID_CARD" | "VOUCH" | "ACCOUNT" | "VERIFY_EMAIL";
export type SignupRoute = "account" | "verify";

export interface SignupDraftState {
  universityId: string;
  method: SignupMethod;
  step: SignupStep;
  requestId: string | null;
  studentEmail: string | null;
  studentEmailVerifiedAt: Date | null;
  idImageRef: string | null;
  vouchId: string | null;
  pendingEmail?: string | null;
}

export type SignupGuard =
  | { action: "allow" }
  | { action: "redirect"; to: string; reason: "expired" | "proof" | "account" };

export const PROOF_STEP: Record<SignupMethod, SignupStep> = {
  STUDENT_EMAIL: "STUDENT_EMAIL",
  ID_CARD: "ID_CARD",
  VOUCH: "VOUCH",
};

export function stepForMethod(method: SignupMethod): SignupStep {
  return PROOF_STEP[method];
}

export function proofPath(slug: string, method: SignupMethod): string {
  switch (method) {
    case "STUDENT_EMAIL":
      return `/signup/${slug}/email`;
    case "ID_CARD":
      return `/signup/${slug}/id`;
    case "VOUCH":
      return `/signup/${slug}/vouch`;
  }
}

export function methodChoicePath(slug: string, reason?: "expired"): string {
  return reason ? `/signup/${slug}?notice=${reason}` : `/signup/${slug}`;
}

/** A draft is usable for this university and has not reached a terminal step. */
export function draftBelongsToUniversity(
  draft: Pick<SignupDraftState, "universityId"> | null,
  universityId: string,
): draft is SignupDraftState {
  return Boolean(draft && draft.universityId === universityId);
}

/**
 * Old drafts created before `step` existed have METHOD plus proof fields.
 * Treat them as if the proof step had been recorded so a deploy never strands
 * somebody halfway through signup.
 */
export function effectiveStep(draft: SignupDraftState): SignupStep {
  if (draft.step !== "METHOD") return draft.step;
  if (draft.method === "STUDENT_EMAIL" && draft.studentEmailVerifiedAt) return "ACCOUNT";
  if (draft.method === "ID_CARD" && draft.idImageRef) return "ACCOUNT";
  if (draft.method === "VOUCH" && draft.vouchId) return "ACCOUNT";
  return "METHOD";
}

export function hasProof(draft: SignupDraftState): boolean {
  const step = effectiveStep(draft);
  if (draft.method === "STUDENT_EMAIL") {
    return Boolean(draft.studentEmailVerifiedAt) && step !== "STUDENT_EMAIL" && step !== "METHOD";
  }
  if (draft.method === "ID_CARD") return Boolean(draft.idImageRef) && step !== "ID_CARD" && step !== "METHOD";
  return Boolean(draft.vouchId) && step !== "VOUCH" && step !== "METHOD";
}

export function guardSignupRoute(input: {
  route: SignupRoute;
  slug: string;
  universityId: string;
  draft: SignupDraftState | null;
}): SignupGuard {
  const { route, slug, universityId, draft } = input;
  if (!draft || draft.universityId !== universityId) {
    return { action: "redirect", to: methodChoicePath(slug, "expired"), reason: "expired" };
  }
  const step = effectiveStep(draft);

  if (route === "account") {
    if (step === "METHOD") {
      return { action: "redirect", to: methodChoicePath(slug, "expired"), reason: "expired" };
    }
    if (step === PROOF_STEP[draft.method] || !hasProof(draft)) {
      return { action: "redirect", to: proofPath(slug, draft.method), reason: "proof" };
    }
    return { action: "allow" };
  }

  // route === "verify"
  if (step === "METHOD" || step === PROOF_STEP[draft.method]) {
    return { action: "redirect", to: proofPath(slug, draft.method), reason: "proof" };
  }
  if (step === "ACCOUNT") {
    return { action: "redirect", to: `/signup/${slug}/account`, reason: "account" };
  }
  if (!draft.pendingEmail) {
    return { action: "redirect", to: `/signup/${slug}/account`, reason: "account" };
  }
  return { action: "allow" };
}
