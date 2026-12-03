import "server-only";
import { writeAudit } from "@/lib/audit";
import type { TenantClient } from "@/lib/db/tenant";
import type { StudentPath } from "@/lib/domain/academic";
import {
  deriveAudienceKind,
  isPublicScope,
  normalizeAudienceLevels,
  type AudienceLevels,
} from "@/lib/domain/audience";
import {
  audienceTargeting,
  type AudienceActor,
  type AudienceSurface,
} from "@/lib/domain/audience-permissions";
import { SocialError } from "@/lib/posts/errors";
import type { SocialViewer } from "./social";

/**
 * Server-side authorisation and validation for a chosen audience. Level sets
 * are checked against the levels that actually exist under the scope node, and
 * a rejected attempt is audited before any content is written.
 */

export interface ResolvedAudience {
  audiencePath: string[];
  audienceLevels: number[];
  audienceKind: "PUBLIC" | "COLLEGE" | "FACULTY" | "DEPARTMENT" | "LEVEL" | "CUSTOM";
  advanced: boolean;
}

function actorFor(viewer: SocialViewer, officialStaff = false): AudienceActor {
  return {
    viewerPath: viewer.studentPath,
    isPlatformAdmin: Boolean(viewer.contentLimitExempt),
    isUniversityAdmin: viewer.isUniversityAdmin,
    isOfficialStaff: officialStaff || Boolean(viewer.isOfficialStaff),
    officerScopePaths: viewer.officerScopePaths ?? [],
  };
}

/**
 * The levels a scope can offer: a department's own levels, the union of its
 * descendants for a college/faculty, and every level for the university.
 */
async function levelsInScope(
  db: TenantClient,
  universityId: string,
  scopePath: readonly string[],
  viewerPath: StudentPath,
): Promise<number[]> {
  const nodes = await db.academicNode.findMany({
    where: { isActive: true },
    select: { id: true, type: true, levels: true },
  });
  if (isPublicScope(scopePath)) {
    const levels = new Set<number>();
    for (const node of nodes) for (const level of node.levels) levels.add(level);
    return [...levels].sort((a, b) => a - b);
  }
  const nodeId = scopePath[scopePath.length - 1];
  const node = nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return [];
  if (node.type === "DEPARTMENT") return [...node.levels].sort((a, b) => a - b);
  const levels = new Set<number>();
  for (const candidate of nodes) if (candidate.type === "DEPARTMENT") for (const level of candidate.levels) levels.add(level);
  if (levels.size === 0) {
    const own = Number(viewerPath[viewerPath.length - 1]);
    if (Number.isInteger(own)) levels.add(own);
  }
  return [...levels].sort((a, b) => a - b);
}

export async function authorizeAudience(input: {
  db: TenantClient;
  viewer: SocialViewer;
  path: readonly (string | number)[];
  levels?: AudienceLevels;
  surface: AudienceSurface;
  /** The write is authored by an official account this viewer staffs. */
  officialStaff?: boolean;
}): Promise<ResolvedAudience> {
  const path = input.path.map(String);
  const levels = normalizeAudienceLevels(input.levels);
  const allowedLevels = await levelsInScope(input.db, input.viewer.universityId, path, input.viewer.studentPath);
  const decision = audienceTargeting(actorFor(input.viewer, input.officialStaff), { path, levels }, {
    surface: input.surface,
    allowedLevels,
  });
  if (!decision.allowed) {
    await writeAudit({
      actorId: input.viewer.userId,
      universityId: input.viewer.universityId,
      action: "audience.violation",
      targetType: "Audience",
      targetId: null,
      metadata: {
        surface: input.surface,
        scope: path.slice(0, 6).join("/"),
        levels,
        code: decision.code,
      },
    });
    throw new SocialError(decision.reason, 403, decision.code);
  }

  const nodeLayer = await scopeLayer(input.db, path);
  return {
    audiencePath: path,
    audienceLevels: levels,
    audienceKind: deriveAudienceKind({
      path,
      levels,
      scopeLayer: isPublicScope(path) ? "university" : nodeLayer,
    }),
    advanced: decision.advanced,
  };
}

async function scopeLayer(
  db: TenantClient,
  path: readonly string[],
): Promise<"university" | "college" | "faculty" | "department" | null> {
  if (isPublicScope(path)) return "university";
  const node = await db.academicNode.findFirst({
    where: { id: path[path.length - 1] },
    select: { type: true },
  });
  if (!node) return null;
  if (node.type === "COLLEGE") return "college";
  if (node.type === "FACULTY") return "faculty";
  return "department";
}

/** Indexed estimate of verified students who would see the item. */
export async function estimateAudienceReach(input: {
  db: TenantClient;
  path: readonly string[];
  levels: number[];
}): Promise<number> {
  const levels = normalizeAudienceLevels(input.levels);
  if (isPublicScope(input.path)) {
    return input.db.user.count({
      where: {
        status: "VERIFIED",
        ...(levels.length > 0 ? { level: { in: levels } } : {}),
      },
    });
  }
  const nodeId = input.path[input.path.length - 1];
  if (!nodeId) return 0;
  const nodes = await input.db.academicNode.findMany({
    select: { id: true, path: true, parentPath: true },
  });
  const descendantIds = nodes
    .filter((node) => {
      const ancestors = (node.path || node.parentPath || "").split("/").filter(Boolean);
      return node.id === nodeId || ancestors.includes(nodeId);
    })
    .map((node) => node.id);
  if (descendantIds.length === 0) return 0;
  return input.db.user.count({
    where: {
      status: "VERIFIED",
      departmentNodeId: { in: descendantIds },
      ...(levels.length > 0 ? { level: { in: levels } } : {}),
    },
  });
}
