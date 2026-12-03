/**
 * A strict administrative hierarchy. Rank decides who may change another
 * account; scope decides where. The ordering is intentionally total: a
 * university admin can never act on a platform admin, and nobody can act on an
 * equal or higher rank (including themselves).
 */
export type AdminRole =
  | "PLATFORM_ADMIN"
  | "UNIVERSITY_ADMIN"
  | "MODERATOR"
  | "OFFICER"
  | "REVIEWER"
  | "OFFICIAL"
  | "STUDENT";

const RANK: Record<AdminRole, number> = {
  PLATFORM_ADMIN: 50,
  UNIVERSITY_ADMIN: 40,
  MODERATOR: 30,
  OFFICER: 30,
  REVIEWER: 30,
  OFFICIAL: 30,
  STUDENT: 10,
};

export function roleRank(role: string | null | undefined): number {
  return RANK[(role ?? "STUDENT") as AdminRole] ?? RANK.STUDENT;
}

export function highestRank(roles: readonly { role: string }[]): number {
  return roles.reduce((highest, assignment) => Math.max(highest, roleRank(assignment.role)), 0);
}

export type AuthorityDecision = { allowed: true } | { allowed: false; reason: string };

/**
 * `actorUniversityId` is the tenant the actor is acting in. A platform admin
 * has no tenant and is allowed in every tenant. University admins are limited
 * to their own university. The target's highest role must be strictly lower.
 */
export function canChangeAccount(input: {
  actorId: string;
  actorRoles: readonly { role: string; universityId: string | null }[];
  actorUniversityId: string;
  targetId: string;
  targetRoles: readonly { role: string; universityId: string | null }[];
  targetUniversityId: string;
}): AuthorityDecision {
  if (input.actorId === input.targetId) {
    return { allowed: false, reason: "You cannot change your own account." };
  }
  if (input.targetUniversityId !== input.actorUniversityId) {
    const platformActor = input.actorRoles.some(
      (assignment) => assignment.role === "PLATFORM_ADMIN" && assignment.universityId === null,
    );
    if (!platformActor) {
      return { allowed: false, reason: "That account is outside your university." };
    }
  }
  const actorRank = highestRank(input.actorRoles);
  const targetRank = highestRank(input.targetRoles);
  if (actorRank <= targetRank) {
    return { allowed: false, reason: "You cannot change an account at your level or above." };
  }
  return { allowed: true };
}

export function canGrantRole(input: {
  actorRoles: readonly { role: string; universityId: string | null }[];
  actorUniversityId: string;
  role: string;
  roleUniversityId: string | null;
}): AuthorityDecision {
  if (input.roleUniversityId !== null && input.roleUniversityId !== input.actorUniversityId) {
    const platformActor = input.actorRoles.some(
      (assignment) => assignment.role === "PLATFORM_ADMIN" && assignment.universityId === null,
    );
    if (!platformActor) return { allowed: false, reason: "That role is outside your university." };
  }
  if (highestRank(input.actorRoles) <= roleRank(input.role)) {
    return { allowed: false, reason: "You cannot grant a role at your level or above." };
  }
  return { allowed: true };
}

export function isLastPlatformAdmin(
  platformAdmins: readonly { userId: string; active: boolean }[],
  targetUserId: string,
): boolean {
  const active = platformAdmins.filter((row) => row.active);
  return active.length === 1 && active[0]?.userId === targetUserId;
}
