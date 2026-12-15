import "server-only";
import { notFound, redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { getSession, type SessionUser } from "./session";
import { getMfaState } from "@/lib/services/mfa";
import { mfaIsFresh, mfaRequiredForRoles, MFA_SESSION_HOURS, MFA_STEP_UP_MINUTES } from "@/lib/domain/mfa";

export type { SessionUser };

/** Any signed-in user, including suspended and pending accounts. */
export async function requireSessionUser(nextPath?: string): Promise<SessionUser> {
  const current = await getSession();
  if (!current) {
    redirect(nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login");
  }
  return current.user;
}

export function hasRole(user: SessionUser, role: Role, universityId?: string): boolean {
  return user.roles.some(
    (assignment) =>
      assignment.role === role && assignment.universityId === (universityId ?? user.universityId),
  );
}

export function isPlatformAdmin(user: SessionUser): boolean {
  return user.roles.some((assignment) => assignment.role === "PLATFORM_ADMIN" && assignment.universityId === null);
}

/** A verified (or alumni) student who finished onboarding. */
export async function requireStudent(nextPath?: string): Promise<SessionUser> {
  const user = await requireSessionUser(nextPath);
  if (user.status === "SUSPENDED") redirect("/suspended");
  if (user.status === "DELETED_PENDING") redirect("/account/deleted");
  if (user.status !== "VERIFIED" && user.status !== "ALUMNI") redirect("/status");
  if (!user.departmentNodeId || !user.level || !user.onboardingCompletedAt) redirect("/onboarding");
  return user;
}

/**
 * Every admin surface needs a confirmed second factor, and the session must
 * have passed it recently. Enrolment comes first: there is no "skip for now".
 */
async function enforceAdminMfa(user: SessionUser, nextPath: string): Promise<void> {
  if (!mfaRequiredForRoles(user.roles, user.universityId)) return;
  const state = await getMfaState(user.id);
  if (!state.confirmed) {
    redirect(`/mfa/enrol?next=${encodeURIComponent(nextPath)}`);
  }
  if (!mfaIsFresh(user.mfaVerifiedAt, new Date(), MFA_SESSION_HOURS * 60)) {
    redirect(`/mfa?next=${encodeURIComponent(nextPath)}`);
  }
}

/** Non-redirecting check for route handlers that answer JSON. */
export async function adminMfaSatisfied(user: SessionUser, minutes = MFA_SESSION_HOURS * 60): Promise<boolean> {
  if (!mfaRequiredForRoles(user.roles, user.universityId)) return true;
  const state = await getMfaState(user.id);
  return state.confirmed && mfaIsFresh(user.mfaVerifiedAt, new Date(), minutes);
}

/**
 * Sensitive admin actions (suspension, role changes, kill switches, ID photo
 * access) require a fresh code, not merely a session that passed hours ago.
 */
export async function requireStepUp(nextPath: string): Promise<SessionUser> {
  const current = await getSession();
  if (!current) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  const { user } = current;
  if (!mfaRequiredForRoles(user.roles, user.universityId)) return user;
  if (!mfaIsFresh(user.mfaVerifiedAt, new Date(), MFA_STEP_UP_MINUTES)) {
    redirect(`/mfa?stepUp=1&next=${encodeURIComponent(nextPath)}`);
  }
  return user;
}

/** University console: admin or reviewer, scoped to their own university. */
export async function requireUniversityRole(allowed: readonly Role[]): Promise<SessionUser> {
  const user = await requireSessionUser("/admin");
  if (user.status === "SUSPENDED") redirect("/suspended");
  if (user.status === "DELETED_PENDING") redirect("/account/deleted");
  const granted = user.roles.some(
    (assignment) => assignment.universityId === user.universityId && allowed.includes(assignment.role as Role),
  );
  if (!granted) notFound();
  if (user.university.status === "OFF") notFound();
  await enforceAdminMfa(user, "/admin");
  return user;
}

export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await requireSessionUser("/platform");
  if (!isPlatformAdmin(user)) notFound();
  await enforceAdminMfa(user, "/platform");
  return user;
}

export interface ApiActor {
  user: SessionUser;
}

/** For route handlers: returns null instead of redirecting. */
export async function getApiActor(): Promise<ApiActor | null> {
  const current = await getSession();
  if (!current) return null;
  return { user: current.user };
}
