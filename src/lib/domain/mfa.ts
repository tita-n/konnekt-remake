/**
 * Which roles must hold a second factor, and how fresh a verification may be.
 * Pure so the guard, the metrics and the tests agree.
 */
export const MFA_ADMIN_ROLES = ["PLATFORM_ADMIN", "UNIVERSITY_ADMIN", "REVIEWER", "MODERATOR"] as const;

/** A session may use admin surfaces this long after a code. */
export const MFA_SESSION_HOURS = 12;

/** Sensitive actions need a verification this recent, not just any session. */
export const MFA_STEP_UP_MINUTES = 10;

export function mfaRequiredForRoles(
  roles: ReadonlyArray<{ role: string; universityId: string | null }>,
  universityId?: string,
): boolean {
  return roles.some(
    (assignment) =>
      (MFA_ADMIN_ROLES as readonly string[]).includes(assignment.role) &&
      (assignment.role === "PLATFORM_ADMIN"
        ? assignment.universityId === null
        : universityId === undefined || assignment.universityId === universityId),
  );
}

/** True when `verifiedAt` exists and is within `minutes` of `now`. */
export function mfaIsFresh(
  verifiedAt: Date | string | null | undefined,
  now: Date = new Date(),
  minutes: number = MFA_STEP_UP_MINUTES,
): boolean {
  if (!verifiedAt) return false;
  const at = verifiedAt instanceof Date ? verifiedAt.getTime() : new Date(verifiedAt).getTime();
  if (!Number.isFinite(at)) return false;
  const age = now.getTime() - at;
  return age >= -60_000 && age <= minutes * 60_000;
}

/** A safe post-MFA destination: a local path, never another origin. */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
