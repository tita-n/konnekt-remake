import "server-only";
import type { SocialViewer } from "./social";
import {
  assertCreationAllowed,
  creationWaitMessage,
  getCreationWaitState,
  type CreationKind,
  type CreationWaitPolicy,
  type CreationWaitState,
  type CreationWaitSubject,
} from "@/lib/domain/creation-wait";
import { SocialError } from "@/lib/posts/errors";

/** Resolve the policy/subject for a viewer, keeping legacy test viewers at 24h. */
export function viewerCreationWaitContext(viewer: SocialViewer): {
  policy: CreationWaitPolicy;
  subject: CreationWaitSubject;
  timeZone: string;
} {
  const policy = viewer.creationWait?.policy ?? { newAccountWaitHours: 24, exemptStaff: true };
  const subject =
    viewer.creationWait?.subject ?? {
      createdAt: new Date(Date.now() - viewer.accountAgeHours * 3_600_000),
      isExemptStaff: false,
      reviewerVerified: false,
    };
  return { policy, subject, timeZone: viewer.timezone };
}

export function viewerCreationWaitState(
  viewer: SocialViewer,
  kind: CreationKind,
  now: Date = new Date(),
): CreationWaitState {
  const context = viewerCreationWaitContext(viewer);
  return getCreationWaitState({ ...context, kind, now });
}

/** Throws a 403 with the exact unlock time before any field validation runs. */
export function assertViewerCreationAllowed(viewer: SocialViewer, kind: CreationKind, now: Date = new Date()): void {
  const context = viewerCreationWaitContext(viewer);
  const unlocksAt = assertCreationAllowed({ ...context, kind, now });
  if (!unlocksAt) return;
  throw new SocialError(creationWaitMessage(kind, unlocksAt, context.timeZone, now), 403, "account_too_new");
}

/** Lightweight variant for pre-shell screens such as onboarding. */
export function sessionCreationWaitState(
  user: {
    createdAt: Date;
    universityId: string;
    roles: Array<{ role: string; universityId: string | null }>;
  },
  university: { newAccountWaitHours: number; exemptStaff: boolean; timezone: string },
  kind: CreationKind,
  now: Date = new Date(),
): CreationWaitState {
  return getCreationWaitState({
    policy: {
      newAccountWaitHours: university.newAccountWaitHours ?? 24,
      exemptStaff: university.exemptStaff ?? true,
    },
    subject: {
      createdAt: user.createdAt,
      isExemptStaff:
        user.roles.some(
          (role) =>
            role.universityId === user.universityId &&
            ["UNIVERSITY_ADMIN", "MODERATOR", "OFFICER", "REVIEWER"].includes(role.role),
        ) ||
        user.roles.some((role) => role.role === "OFFICIAL") ||
        user.roles.some((role) => role.role === "PLATFORM_ADMIN" && role.universityId === null),
      reviewerVerified: false,
    },
    timeZone: university.timezone ?? "Africa/Lagos",
    kind,
    now,
  });
}
