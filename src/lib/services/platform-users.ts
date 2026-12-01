import "server-only";
import type { Role, UserStatus } from "@prisma/client";
import { platformDb } from "@/lib/db/platform";
import { assertUserTransition } from "@/lib/domain/status";
import { canChangeAccount, canGrantRole, highestRank, isLastPlatformAdmin, roleRank } from "@/lib/domain/authority";
import { revokeAllSessions } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";

export const PLATFORM_USER_PAGE_SIZE = 25;

const ASSIGNABLE_ROLES: Role[] = ["UNIVERSITY_ADMIN", "REVIEWER", "MODERATOR", "OFFICIAL"];

async function authorityFor(actorId: string, targetId: string) {
  const target = await platformDb.user.findUnique({
    where: { id: targetId },
    select: {
      id: true,
      universityId: true,
      status: true,
      fullName: true,
      username: true,
      email: true,
      suspendedUntil: true,
      roles: { select: { id: true, role: true, universityId: true } },
    },
  });
  if (!target) return null;
  const actorRoles = await platformDb.roleAssignment.findMany({
    where: { userId: actorId },
    select: { role: true, universityId: true },
  });
  const decision = canChangeAccount({
    actorId,
    actorRoles,
    actorUniversityId: target.universityId,
    targetId: target.id,
    targetRoles: target.roles,
    targetUniversityId: target.universityId,
  });
  return { target, actorRoles, decision };
}

async function activePlatformAdmins() {
  const rows = await platformDb.roleAssignment.findMany({
    where: { role: "PLATFORM_ADMIN" },
    select: { userId: true, user: { select: { status: true } } },
  });
  return rows.map((row) => ({
    userId: row.userId,
    active: row.user.status === "VERIFIED" || row.user.status === "ALUMNI",
  }));
}

export interface PlatformUserFilters {
  q?: string;
  status?: UserStatus | "ALL";
  universityId?: string;
  page: number;
}

export async function listPlatformUsers(filters: PlatformUserFilters) {
  const page = Math.max(1, Math.min(10_000, Math.trunc(filters.page) || 1));
  const q = filters.q?.trim();
  const where = {
    ...(filters.universityId ? { universityId: filters.universityId } : {}),
    ...(filters.status && filters.status !== "ALL" ? { status: filters.status } : {}),
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" as const } },
            { username: { contains: q, mode: "insensitive" as const } },
            { email: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [rows, total, universities] = await Promise.all([
    platformDb.user.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * PLATFORM_USER_PAGE_SIZE,
      take: PLATFORM_USER_PAGE_SIZE,
      select: {
        id: true,
        fullName: true,
        username: true,
        email: true,
        status: true,
        photoUrl: true,
        createdAt: true,
        lastActiveAt: true,
        university: { select: { id: true, name: true, shortName: true, slug: true } },
        roles: { select: { role: true, universityId: true } },
      },
    }),
    platformDb.user.count({ where }),
    platformDb.university.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, shortName: true },
    }),
  ]);
  return {
    rows,
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PLATFORM_USER_PAGE_SIZE)),
    universities,
  };
}

export async function getPlatformUserDetail(actorId: string, userId: string) {
  const found = await authorityFor(actorId, userId);
  if (!found) return null;
  const { target, actorRoles, decision } = found;
  const [university, suspensionHistory, appeals] = await Promise.all([
    platformDb.university.findUnique({
      where: { id: target.universityId },
      select: { id: true, name: true, shortName: true, slug: true, status: true },
    }),
    platformDb.auditLog.findMany({
      where: {
        targetType: "User",
        targetId: target.id,
        action: { in: ["student.suspended", "student.reinstated", "student.marked_alumni", "platform.user_status_changed"] },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { action: true, metadata: true, createdAt: true, actor: { select: { fullName: true } } },
    }),
    platformDb.auditLog.findMany({
      where: { targetType: "User", targetId: target.id, action: "student.suspension_appealed" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { metadata: true, createdAt: true },
    }),
  ]);
  const lastPlatformAdmin = target.roles.some((role) => role.role === "PLATFORM_ADMIN")
    ? isLastPlatformAdmin(await activePlatformAdmins(), target.id)
    : false;
  const actorRank = highestRank(actorRoles);
  const grantableRoles = ASSIGNABLE_ROLES.filter(
    (role) =>
      canGrantRole({
        actorRoles,
        actorUniversityId: target.universityId,
        role,
        roleUniversityId: target.universityId,
      }).allowed,
  );
  return {
    target,
    university,
    suspensionHistory,
    appeals,
    lastPlatformAdmin,
    canSuspend: decision.allowed && target.status !== "SUSPENDED" && !lastPlatformAdmin && actorRank > roleRank("STUDENT"),
    canReinstate: decision.allowed && target.status === "SUSPENDED",
    canManageRoles: decision.allowed,
    grantableRoles,
  };
}

export interface PlatformUserResult {
  ok: boolean;
  error?: string;
}

export async function setPlatformUserStatus(input: {
  actorId: string;
  userId: string;
  target: "SUSPENDED" | "VERIFIED";
  reason: string;
  until?: string | null;
}): Promise<PlatformUserResult> {
  const reason = input.reason.trim().slice(0, 300);
  if (!reason) return { ok: false, error: "A reason is required. The account holder sees it." };
  const found = await authorityFor(input.actorId, input.userId);
  if (!found) return { ok: false, error: "Account not found." };
  const { target, decision } = found;
  if (!decision.allowed) return { ok: false, error: decision.reason };
  if (target.status === "DELETED_PENDING") {
    return { ok: false, error: "An account awaiting deletion cannot be changed here." };
  }
  if (input.target === "SUSPENDED") {
    if (!["VERIFIED", "ALUMNI"].includes(target.status)) {
      return { ok: false, error: "Only verified students or alumni can be suspended." };
    }
    if (target.roles.some((role) => role.role === "PLATFORM_ADMIN")) {
      const admins = await activePlatformAdmins();
      if (isLastPlatformAdmin(admins, target.id)) {
        return { ok: false, error: "The last active platform admin cannot be suspended." };
      }
    }
  } else if (target.status !== "SUSPENDED") {
    return { ok: false, error: "Only a suspended account can be reinstated." };
  }
  try {
    assertUserTransition(target.status, input.target);
  } catch {
    return { ok: false, error: "That change is not allowed from the current status." };
  }

  const until = input.target === "SUSPENDED" && input.until ? new Date(input.until) : null;
  if (until && Number.isNaN(until.getTime())) return { ok: false, error: "The suspension end date is invalid." };

  try {
    await platformDb.user.update({
      where: { id: target.id },
      data: {
        status: input.target,
        ...(input.target === "SUSPENDED" ? { suspendedUntil: until } : { suspendedUntil: null }),
      },
    });
  } catch (error) {
    if (error instanceof Error && /last active platform admin/i.test(error.message)) {
      return { ok: false, error: "The last active platform admin cannot be suspended." };
    }
    throw error;
  }
  // A platform admin's university membership may be suspended while the
  // platform console must stay reachable. Their app APIs are still blocked by
  // the session status gate, but the console session is deliberately kept.
  const platformAdmin = target.roles.some((role) => role.role === "PLATFORM_ADMIN" && role.universityId === null);
  if (input.target === "SUSPENDED" && !platformAdmin) await revokeAllSessions(target.id);
  await writeAudit({
    actorId: input.actorId,
    universityId: target.universityId,
    action: input.target === "SUSPENDED" ? "student.suspended" : "student.reinstated",
    targetType: "User",
    targetId: target.id,
    metadata: {
      from: target.status,
      to: input.target,
      reason,
      until: until?.toISOString() ?? null,
      surface: "platform",
    },
  });
  return { ok: true };
}

export async function grantPlatformUserRole(input: {
  actorId: string;
  userId: string;
  role: Role;
  reason: string;
}): Promise<PlatformUserResult> {
  const reason = input.reason.trim().slice(0, 300);
  if (!reason) return { ok: false, error: "A reason is required for a role change." };
  if (!ASSIGNABLE_ROLES.includes(input.role)) {
    return { ok: false, error: "That role cannot be granted from this screen." };
  }
  const found = await authorityFor(input.actorId, input.userId);
  if (!found) return { ok: false, error: "Account not found." };
  const { target, actorRoles, decision } = found;
  if (!decision.allowed) return { ok: false, error: decision.reason };
  const grant = canGrantRole({
    actorRoles,
    actorUniversityId: target.universityId,
    role: input.role,
    roleUniversityId: target.universityId,
  });
  if (!grant.allowed) return { ok: false, error: grant.reason };
  if (target.roles.some((role) => role.role === input.role && role.universityId === target.universityId)) {
    return { ok: true };
  }
  await platformDb.roleAssignment.create({
    data: {
      userId: target.id,
      universityId: target.universityId,
      role: input.role,
      grantedBy: input.actorId,
    },
  });
  await revokeAllSessions(target.id);
  await writeAudit({
    actorId: input.actorId,
    universityId: target.universityId,
    action: "platform.user_role_granted",
    targetType: "User",
    targetId: target.id,
    metadata: { role: input.role, reason },
  });
  return { ok: true };
}

export async function revokePlatformUserRole(input: {
  actorId: string;
  userId: string;
  assignmentId: string;
  reason: string;
}): Promise<PlatformUserResult> {
  const reason = input.reason.trim().slice(0, 300);
  if (!reason) return { ok: false, error: "A reason is required for a role change." };
  const found = await authorityFor(input.actorId, input.userId);
  if (!found) return { ok: false, error: "Account not found." };
  const { target, decision } = found;
  if (!decision.allowed) return { ok: false, error: decision.reason };
  const assignment = target.roles.find((role) => role.id === input.assignmentId);
  if (!assignment) return { ok: false, error: "Role not found on that account." };
  if (assignment.role === "PLATFORM_ADMIN") {
    return { ok: false, error: "Platform admin roles are not changed from this screen." };
  }
  if (assignment.role === "UNIVERSITY_ADMIN") {
    const remaining = await platformDb.roleAssignment.count({
      where: { universityId: target.universityId, role: "UNIVERSITY_ADMIN", id: { not: assignment.id } },
    });
    if (remaining === 0) return { ok: false, error: "A university needs at least one admin." };
  }
  await platformDb.roleAssignment.delete({ where: { id: assignment.id } });
  await revokeAllSessions(target.id);
  await writeAudit({
    actorId: input.actorId,
    universityId: target.universityId,
    action: "platform.user_role_revoked",
    targetType: "User",
    targetId: target.id,
    metadata: { role: assignment.role, reason },
  });
  return { ok: true };
}
