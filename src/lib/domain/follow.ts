/**
 * Pure follow rules. No database or server imports, so both the service and the
 * UI can share the vocabulary and unit tests can cover every branch.
 */

export const FOLLOW_LIMITS = {
  /** Follows per day for an established account. */
  daily: 100,
  /** Follows per day for an account younger than 24 hours. */
  dailyYoung: 20,
  /** Candidate rows returned by one discovery or search request. */
  pageSize: 20,
} as const;

export const DISCOVERY_CHIPS = [
  "department",
  "level",
  "communities",
  "interests",
  "new",
] as const;

export type DiscoveryChip = (typeof DISCOVERY_CHIPS)[number];

export const DISCOVERY_CHIP_LABELS: Record<DiscoveryChip, string> = {
  department: "Same department",
  level: "My level",
  communities: "Shared communities",
  interests: "Shared interests",
  new: "New students",
};

export type DiscoveryReason =
  | { kind: "department"; count: 0 }
  | { kind: "level"; count: 0 }
  | { kind: "communities"; count: number }
  | { kind: "interests"; count: number }
  | { kind: "new"; count: 0 }
  | { kind: "search"; count: 0 };

/** One short, factual line for a discovery row. Never invent a statistic. */
export function discoveryReasonLabel(reason: DiscoveryReason): string {
  switch (reason.kind) {
    case "communities":
      return reason.count === 1 ? "1 shared community" : `${reason.count} shared communities`;
    case "interests":
      return reason.count === 1 ? "1 shared interest" : `${reason.count} shared interests`;
    case "department":
      return "Same department";
    case "level":
      return "In your level";
    case "new":
      return "New on campus";
    default:
      return "Found by search";
  }
}

/** Follows are one-way and only ever exist inside a single university. */
export function canFollow(input: {
  actorId: string;
  targetId: string;
  actorUniversityId: string;
  targetUniversityId: string;
  actorStatus: string;
  targetStatus: string;
  blockedEitherWay: boolean;
}): { allowed: true } | { allowed: false; reason: "self" | "tenant" | "inactive" | "blocked" } {
  if (input.actorId === input.targetId) return { allowed: false, reason: "self" };
  if (input.actorUniversityId !== input.targetUniversityId) return { allowed: false, reason: "tenant" };
  if (input.actorStatus !== "VERIFIED" && input.actorStatus !== "ALUMNI") {
    return { allowed: false, reason: "inactive" };
  }
  if (input.targetStatus !== "VERIFIED" && input.targetStatus !== "ALUMNI") {
    return { allowed: false, reason: "inactive" };
  }
  if (input.blockedEitherWay) return { allowed: false, reason: "blocked" };
  return { allowed: true };
}

/**
 * Who may appear in discovery and people search. Hidden users are removed from
 * suggestions entirely, not merely filtered out of a single chip.
 */
export function isDiscoverable(input: { status: string; discoverable: boolean }): boolean {
  if (!input.discoverable) return false;
  if (input.status !== "VERIFIED" && input.status !== "ALUMNI") return false;
  return true;
}
