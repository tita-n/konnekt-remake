import type { SessionUser } from "./session";

/**
 * The Create sheet may offer "Post an announcement" only to people who can
 * actually open /official/compose: university/platform admins and staff
 * assigned to an active official account.
 */
export function canAnnounce(
  user: Pick<SessionUser, "roles" | "universityId">,
  hasOfficialAccount: boolean,
): boolean {
  if (hasOfficialAccount) return true;
  return user.roles.some(
    (assignment) =>
      (assignment.role === "PLATFORM_ADMIN" && assignment.universityId === null) ||
      (assignment.role === "UNIVERSITY_ADMIN" && assignment.universityId === user.universityId),
  );
}
