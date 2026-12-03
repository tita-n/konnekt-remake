import type { StudentPath } from "./academic";
import {
  isLegacyAudience,
  isValidScopePath,
  normalizeAudienceLevels,
  type AudienceLevels,
} from "./audience";

/**
 * Who may choose which audience. The everyday presets stay open to every
 * student; only authorised roles may add a level set or a scope outside their
 * own path. The server calls this on every composer and API request, and an
 * attempted violation is audited before any write happens.
 */

export type AudienceSurface = "post" | "event" | "announcement";

export interface AudienceActor {
  viewerPath: StudentPath;
  isPlatformAdmin: boolean;
  isUniversityAdmin: boolean;
  isOfficialStaff: boolean;
  /** Resolved scope node paths: [universityId, ...ancestors, nodeId]. */
  officerScopePaths: readonly (readonly string[])[];
}

export interface AudienceTarget {
  path: readonly (string | number)[];
  levels?: AudienceLevels;
}

export type TargetingDecision =
  | { allowed: true; advanced: boolean }
  | { allowed: false; code: "invalid_scope" | "level_not_available" | "outside_scope" | "not_allowed"; reason: string };

function denied(
  code: Extract<TargetingDecision, { allowed: false }>["code"],
  reason: string,
): TargetingDecision {
  return { allowed: false, code, reason };
}

function pathStartsWith(path: readonly string[], prefix: readonly string[]): boolean {
  if (prefix.length > path.length) return false;
  return prefix.every((segment, index) => String(segment) === String(path[index]));
}

export function audienceTargeting(
  actor: AudienceActor,
  target: AudienceTarget,
  options: { surface?: AudienceSurface; allowedLevels?: readonly number[] } = {},
): TargetingDecision {
  const path = target.path.map(String);
  const levels = normalizeAudienceLevels(target.levels);
  if (!isValidScopePath(path)) {
    return denied("invalid_scope", "Choose an academic scope.");
  }
  if (levels.length > 0 && options.allowedLevels && !levels.every((level) => options.allowedLevels!.includes(level))) {
    return denied("level_not_available", "One of those levels does not exist in that scope.");
  }

  const legacy = isLegacyAudience({ path, levels }, actor.viewerPath);
  if (legacy) return { allowed: true, advanced: false };

  const advanced = true;
  const publicScope = path.length === 1;
  const sameUniversity = path[0] === String(actor.viewerPath[0]);

  if (actor.isPlatformAdmin) return { allowed: true, advanced };
  if (actor.isUniversityAdmin) {
    return publicScope || sameUniversity
      ? { allowed: true, advanced }
      : denied("outside_scope", "That scope is outside your university.");
  }
  // Official accounts may target any node in their university for the events
  // and announcements they author. They never gain wider post audiences.
  if (actor.isOfficialStaff && options.surface !== "post") {
    return publicScope || sameUniversity
      ? { allowed: true, advanced }
      : denied("outside_scope", "That scope is outside your university.");
  }
  if (actor.officerScopePaths.length > 0) {
    const covered = actor.officerScopePaths.some(
      (scope) => !publicScope && pathStartsWith(path, scope),
    );
    return covered
      ? { allowed: true, advanced }
      : denied("outside_scope", "Officers can only target their own node and its descendants.");
  }
  return denied(
    "not_allowed",
    "Only the everyday presets are available on this account. Ask a university admin for an officer role.",
  );
}
