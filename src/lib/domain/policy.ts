/**
 * Policy acceptance is per university: a campus can amend its own terms, and a
 * student is asked again when the version they accepted differs from the
 * current one. Legacy rows with no recorded version are asked once, which is
 * the safe direction.
 */

export const POLICY_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isPolicyVersion(value: unknown): value is string {
  return typeof value === "string" && POLICY_VERSION_PATTERN.test(value);
}

export function needsPolicyAcceptance(
  accepted: string | null | undefined,
  current: string | null | undefined,
): boolean {
  if (!current) return false;
  return (accepted ?? "") !== current;
}

export function describePolicyChange(accepted: string | null | undefined, current: string): string {
  if (!accepted) return `These are version ${current}. We have no record of you accepting an earlier version.`;
  if (accepted === current) return `You accepted version ${current}.`;
  return `You accepted version ${accepted}. The current version is ${current}.`;
}
