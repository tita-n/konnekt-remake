import "server-only";
import { writeAudit } from "@/lib/audit";
import { platformDb } from "@/lib/db/platform";
import { canChangeAccount, canGrantRole } from "@/lib/domain/authority";

/**
 * Officer assignment. An OFFICER is scoped to exactly one academic node and
 * may target that node or any descendant with any level set. Only a university
 * admin of the same university or a platform admin may assign or remove one,
 * every change carries a reason and every change is audited.
 */

export interface OfficerAssignment {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  status: string;
  nodeId: string;
  nodeName: string;
  nodeType: string;
  createdAt: Date;
  grantedBy: string | null;
}

export interface OfficerActor {
  id: string;
  universityId: string;
}

async function actorRoles(actorId: string) {
  return platformDb.roleAssignment.findMany({
    where: { userId: actorId },
    select: { role: true, universityId: true },
  });
}

function cleanReason(reason: string): string | null {
  const trimmed = reason.trim();
  return trimmed.length >= 3 && trimmed.length <= 300 ? trimmed : null;
}

export async function listOfficers(universityId: string): Promise<OfficerAssignment[]> {
  const rows = await platformDb.roleAssignment.findMany({
    where: { universityId, role: "OFFICER" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      grantedBy: true,
      createdAt: true,
      scopeNodeId: true,
      user: { select: { username: true, fullName: true, status: true } },
      scopeNode: { select: { id: true, name: true, type: true } },
    },
  });
  return rows.flatMap((row) =>
    row.scopeNode
      ? [
          {
            id: row.id,
            userId: row.userId,
            username: row.user.username,
            fullName: row.user.fullName,
            status: row.user.status,
            nodeId: row.scopeNode.id,
            nodeName: row.scopeNode.name,
            nodeType: row.scopeNode.type,
            createdAt: row.createdAt,
            grantedBy: row.grantedBy,
          },
        ]
      : [],
  );
}

export async function assignOfficer(input: {
  actor: OfficerActor;
  targetUserId: string;
  nodeId: string;
  reason: string;
  ip?: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: "Give a reason between 3 and 300 characters." };

  const [node, target] = await Promise.all([
    platformDb.academicNode.findFirst({
      where: { id: input.nodeId, universityId: input.actor.universityId },
      select: { id: true, universityId: true },
    }),
    platformDb.user.findFirst({
      where: { id: input.targetUserId, universityId: input.actor.universityId },
      select: { id: true, status: true },
    }),
  ]);
  if (!node) return { ok: false, error: "That academic node is not in your university." };
  if (!target) return { ok: false, error: "That account is not in your university." };
  if (target.status !== "VERIFIED" && target.status !== "ALUMNI") {
    return { ok: false, error: "Only a verified account can be an officer." };
  }

  const roles = await actorRoles(input.actor.id);
  const authority = canGrantRole({
    actorRoles: roles,
    actorUniversityId: input.actor.universityId,
    role: "OFFICER",
    roleUniversityId: input.actor.universityId,
  });
  if (!authority.allowed) return { ok: false, error: authority.reason };

  const existing = await platformDb.roleAssignment.findFirst({
    where: {
      userId: input.targetUserId,
      universityId: input.actor.universityId,
      role: "OFFICER",
      scopeNodeId: input.nodeId,
    },
    select: { id: true },
  });
  if (existing) return { ok: true, id: existing.id };

  const created = await platformDb.roleAssignment.create({
    data: {
      userId: input.targetUserId,
      universityId: input.actor.universityId,
      role: "OFFICER",
      scopeNodeId: input.nodeId,
      grantedBy: input.actor.id,
    },
    select: { id: true },
  });
  await writeAudit({
    actorId: input.actor.id,
    universityId: input.actor.universityId,
    action: "officer.assigned",
    targetType: "RoleAssignment",
    targetId: created.id,
    metadata: { userId: input.targetUserId, nodeId: input.nodeId, role: "OFFICER", reason },
    ip: input.ip,
  });
  return { ok: true, id: created.id };
}

export async function removeOfficer(input: {
  actor: OfficerActor;
  assignmentId: string;
  reason: string;
  ip?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const reason = cleanReason(input.reason);
  if (!reason) return { ok: false, error: "Give a reason between 3 and 300 characters." };

  const assignment = await platformDb.roleAssignment.findFirst({
    where: { id: input.assignmentId, universityId: input.actor.universityId, role: "OFFICER" },
    select: { id: true, userId: true, scopeNodeId: true },
  });
  if (!assignment) return { ok: false, error: "Officer assignment not found." };

  const [roles, targetRoles] = await Promise.all([
    actorRoles(input.actor.id),
    actorRoles(assignment.userId),
  ]);
  const authority = canChangeAccount({
    actorId: input.actor.id,
    actorRoles: roles,
    actorUniversityId: input.actor.universityId,
    targetId: assignment.userId,
    targetRoles,
    targetUniversityId: input.actor.universityId,
  });
  if (!authority.allowed) return { ok: false, error: authority.reason };

  await platformDb.$transaction([
    platformDb.roleAssignment.delete({ where: { id: assignment.id } }),
    platformDb.session.updateMany({
      where: { userId: assignment.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  await writeAudit({
    actorId: input.actor.id,
    universityId: input.actor.universityId,
    action: "officer.removed",
    targetType: "RoleAssignment",
    targetId: assignment.id,
    metadata: { userId: assignment.userId, nodeId: assignment.scopeNodeId, role: "OFFICER", reason },
    ip: input.ip,
  });
  return { ok: true };
}
