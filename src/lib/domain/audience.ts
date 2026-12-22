import type { Prisma } from "@prisma/client";
import type { AudiencePath, StudentPath } from "./academic";

/**
 * The single audience model shared by posts, events and announcements.
 *
 * An audience is a SCOPE NODE plus an optional LEVEL SET:
 *   - the scope node is a path prefix (university, college, faculty or
 *     department). The legacy university token is ["PUBLIC"].
 *   - the level set is a list of class levels; an empty list means every level.
 *
 * A viewer sees an item when their academic path is under the scope node AND
 * (the level set is empty OR the viewer's CURRENT level is in the set). The
 * level is read at request time, so a promoted student stops seeing items
 * targeted at their old level without any write to those items.
 *
 * Legacy mapping (exact):
 *   Public            -> ["PUBLIC"], no levels
 *   My College/Faculty-> that node, no levels
 *   My Department     -> department node, no levels
 *   My Level          -> department node, [author's level]
 */

export type AudienceLevels = readonly number[];

export interface AudienceScope {
  path: AudiencePath;
  levels: AudienceLevels;
}

export interface AudienceShape extends AudienceScope {
  audienceKind: string;
  communityId?: string | null;
}

export const PUBLIC_SCOPE: readonly string[] = ["PUBLIC"];
export const ALL_LEVELS: readonly number[] = [];

/** Levels exist only as three-digit class years in this product. */
export function normalizeAudienceLevels(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const levels = new Set<number>();
  for (const value of input) {
    const level = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (!Number.isInteger(level) || level < 100 || level > 900) continue;
    levels.add(level);
  }
  return [...levels].sort((a, b) => a - b);
}

/** The level segment is always the last element of a student path. */
export function viewerLevelFromPath(viewerPath: StudentPath): number | null {
  const last = viewerPath[viewerPath.length - 1];
  const level = typeof last === "number" ? last : Number(last);
  return Number.isInteger(level) && level >= 100 && level <= 900 ? level : null;
}

/** True for the legacy ["PUBLIC"] token, which means the whole university. */
export function isPublicScope(path: AudiencePath): boolean {
  return path.length === 1 && String(path[0]) === "PUBLIC";
}

export function isValidScopePath(path: AudiencePath): boolean {
  if (!Array.isArray(path) || path.length === 0) return false;
  if (path.length === 1) return String(path[0]) === "PUBLIC";
  return path.every((segment) => String(segment) !== "PUBLIC");
}

/**
 * The one visibility decision. Tenant scope is enforced separately by the
 * tenant client; this decides the academic audience only.
 */
export function canSeeAudience(viewerPath: StudentPath, audience: AudienceScope): boolean {
  if (!Array.isArray(viewerPath) || !Array.isArray(audience.path)) return false;
  if (audience.path.length === 0) return false;
  const level = viewerLevelFromPath(viewerPath);
  if (level === null) return false;
  if (audience.levels.length > 0 && !audience.levels.includes(level)) return false;
  if (isPublicScope(audience.path)) return true;
  // A scope node is never the viewer's level segment: it is university, college,
  // faculty or department. Requiring it to be shorter than the viewer path
  // keeps a level from ever acting as a scope node.
  if (audience.path.length >= viewerPath.length) return false;
  for (let index = 0; index < audience.path.length; index += 1) {
    if (String(audience.path[index]) !== String(viewerPath[index])) return false;
  }
  return true;
}

/** Scope prefixes the viewer can legitimately be under, broadest first. */
export function visibleScopePaths(viewerPath: StudentPath): string[][] {
  const paths: string[][] = [[...PUBLIC_SCOPE]];
  // Drop the trailing level segment: a level is not a scope node.
  for (let length = 2; length < viewerPath.length; length += 1) {
    paths.push(viewerPath.slice(0, length).map(String));
  }
  return paths;
}

/** One academic audience branch, independent of any Prisma model. */
export type AudienceCondition =
  | { audienceKind: "PUBLIC"; audienceLevels: { equals: number[] } }
  | {
      audiencePath: { equals: string[] };
      audienceLevels: { equals: number[] } | { has: number };
    };

/**
 * The academic branches a viewer may see. It lives in the same query as the
 * tenant and status predicates, so the feed round-trip budget is unchanged.
 * Callers must still recheck every row with canSeeAudience.
 */
export function visibleAudienceConditions(viewerPath: StudentPath): AudienceCondition[] {
  const level = viewerLevelFromPath(viewerPath);
  if (level === null) {
    // Never widen: an unusable viewer path matches nothing.
    return [{ audienceKind: "PUBLIC", audienceLevels: { equals: [] } }];
  }
  const scopePaths = visibleScopePaths(viewerPath);
  return [
    // The scope node with an empty level set means every level under it.
    ...scopePaths.map(
      (path): AudienceCondition =>
        isPublicScope(path)
          ? { audienceKind: "PUBLIC", audienceLevels: { equals: [] } }
          : { audiencePath: { equals: path }, audienceLevels: { equals: [] } },
    ),
    // The scope node narrowed to the viewer's current level.
    ...scopePaths
      .filter((path) => !isPublicScope(path))
      .map(
        (path): AudienceCondition => ({
          audiencePath: { equals: path },
          audienceLevels: { has: level },
        }),
      ),
    // University-wide ("PUBLIC" scope) targeting narrowed to the viewer's
    // level. The stored kind for this combination is CUSTOM, so the branch is
    // keyed on the path rather than the kind. Without it a CUSTOM audience such
    // as Freshers' 100L is readable by canSeeAudience but never reaches the
    // candidate rows.
    { audiencePath: { equals: ["PUBLIC"] }, audienceLevels: { has: level } },
  ];
}

/**
 * Post filter. `communityId` exists on Post, so this is the only place the
 * academic prefilter excludes community posts.
 */
export function visiblePostAudienceFilter(viewerPath: StudentPath): Prisma.PostWhereInput {
  return {
    communityId: null,
    OR: visibleAudienceConditions(viewerPath),
  };
}

/**
 * Event filter. `communityId` exists on Event; community events are added by
 * the caller as a separate branch. Announcement, which has no `communityId`
 * column, cannot use this function.
 */
export function visibleEventAudienceFilter(viewerPath: StudentPath): Prisma.EventWhereInput {
  return {
    communityId: null,
    OR: visibleAudienceConditions(viewerPath),
  };
}

/**
 * Announcement filter. The model has no `communityId` column, so adding one
 * is a compile error here instead of a runtime Prisma rejection.
 */
export function visibleAnnouncementAudienceFilter(
  viewerPath: StudentPath,
): Prisma.AnnouncementWhereInput {
  return {
    OR: visibleAudienceConditions(viewerPath),
  };
}

/**
 * Can this item be addressed by this viewer at all? Independent of role: a
 * student may use only the four legacy presets; advanced combinations are
 * authorized in `audienceTargeting`.
 */
export function isLegacyAudience(scope: AudienceScope, viewerPath: StudentPath): boolean {
  if (!canSeeAudience(viewerPath, scope)) return false;
  if (scope.levels.length === 0) {
    return visibleScopePaths(viewerPath).some(
      (path) => path.join("\u0000") === scope.path.map(String).join("\u0000"),
    );
  }
  if (scope.levels.length !== 1) return false;
  const level = viewerLevelFromPath(viewerPath);
  if (scope.levels[0] !== level) return false;
  // My Level is exactly the viewer's department node plus their level.
  const department = viewerPath.slice(0, -1).map(String);
  return scope.path.map(String).join("\u0000") === department.join("\u0000");
}

/**
 * Derive the stored kind. Legacy presets keep their names; every other
 * combination is CUSTOM. `scopeLayer` is supplied by the composer, which knows
 * whether the chosen node is a college, faculty or department.
 */
export function deriveAudienceKind(input: {
  path: AudiencePath;
  levels: AudienceLevels;
  scopeLayer?: "university" | "college" | "faculty" | "department" | null;
}): "PUBLIC" | "COLLEGE" | "FACULTY" | "DEPARTMENT" | "LEVEL" | "CUSTOM" {
  if (isPublicScope(input.path) && input.levels.length === 0) return "PUBLIC";
  if (input.levels.length === 0) {
    if (input.scopeLayer === "college") return "COLLEGE";
    if (input.scopeLayer === "faculty") return "FACULTY";
    if (input.scopeLayer === "department") return "DEPARTMENT";
    return "CUSTOM";
  }
  if (input.levels.length === 1 && input.scopeLayer === "department") return "LEVEL";
  return "CUSTOM";
}

/** A repost/quote inherits scope and levels verbatim; it can never widen. */
export function inheritedAudience(original: AudienceShape): {
  audiencePath: string[];
  audienceLevels: number[];
  audienceKind: string;
} {
  return {
    audiencePath: original.path.map(String),
    audienceLevels: [...original.levels],
    audienceKind: original.audienceKind,
  };
}

/** Human sentence for a level set: "100", "100 and 200", "100, 200 and 300". */
export function levelsPhrase(levels: AudienceLevels): string {
  const sorted = [...levels].sort((a, b) => a - b);
  if (sorted.length === 0) return "All levels";
  if (sorted.length === 1) return `${sorted[0]} level`;
  if (sorted.length === 2) return `${sorted[0]} and ${sorted[1]} level`;
  return `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]} level`;
}

/** One Public audience label everywhere, with the university when known. */
export function publicAudienceLabel(universityName?: string | null): string {
  const name = universityName?.trim();
  return name ? `Public · ${name}` : "Public";
}

/**
 * Plain-language audience label used by post, event and announcement cards,
 * drafts and the share sheet. Never invents a scope: when names are absent it
 * falls back to a neutral phrase.
 */
export function audienceScopeLabel(input: {
  path: AudiencePath;
  levels: AudienceLevels;
  kind?: string | null;
  communityName?: string | null;
  labels?: { college?: string; faculty?: string; department?: string };
  names?: { university?: string | null; college?: string | null; faculty?: string | null; department?: string | null };
}): string {
  const labels = input.labels ?? {};
  const names = input.names ?? {};
  if (input.kind === "COMMUNITY") return input.communityName ? `Community: ${input.communityName}` : "Community";
  const levels = levelsPhrase(input.levels);
  if (isPublicScope(input.path)) {
    return input.levels.length === 0
      ? publicAudienceLabel(names.university)
      : `${levels} students${names.university ? `, ${names.university}` : ""}`;
  }
  // The deepest named layer wins; the path itself carries no type labels.
  const scope =
    names.department
      ? `${labels.department ?? "Department"} of ${names.department}`
      : names.faculty
        ? `${labels.faculty ?? "Faculty"} of ${names.faculty}`
        : names.college
          ? `${labels.college ?? "College"} of ${names.college}`
          : "your academic scope";
  if (input.levels.length === 0) return `All students of ${scope}`;
  return `${levels} students of ${scope}`;
}
