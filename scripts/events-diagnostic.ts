/**
 * Staging-only events diagnostic. Prints counts only — no titles, names,
 * usernames, ids or any other personal data.
 *
 * It runs the same `listEvents` loader the Events hub uses, for synthetic
 * viewers built from the academic tree, so a visibility mismatch shows up as a
 * count difference rather than being inferred from a query.
 *
 * Guarded to the `staging` GitHub Environment. A local run is allowed only
 * outside production with EVENTS_DIAGNOSTIC_LOCAL=1 and labels itself local.
 */
import { platformDb } from "@/lib/db/platform";
import { listEvents } from "@/lib/services/events";
import type { SocialViewer } from "@/lib/services/social";

function guard(): "staging" | "local" {
  if (process.env.EVENTS_DIAGNOSTIC_ENV === "staging") return "staging";
  if (process.env.EVENTS_DIAGNOSTIC_LOCAL === "1" && process.env.NODE_ENV !== "production") return "local";
  console.error("Refusing to run: this job is staging-only (EVENTS_DIAGNOSTIC_ENV=staging).");
  process.exit(1);
}

function viewerFor(input: {
  universityId: string;
  timezone: string;
  ancestors: string[];
  departmentId: string;
  level: number;
}): SocialViewer {
  return {
    userId: `diagnostic-${input.departmentId}-${input.level}`,
    universityId: input.universityId,
    studentPath: [input.universityId, ...input.ancestors, input.departmentId, input.level],
    departmentId: input.departmentId,
    level: input.level,
    username: "diagnostic",
    fullName: "Diagnostic viewer",
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: null, faculty: null, department: null },
    accountAgeHours: 1000,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: input.timezone,
    showEventAttendance: true,
  };
}

async function main() {
  const environment = guard();
  const university = await platformDb.university.findFirst({
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: { id: true, timezone: true },
  });
  if (!university) {
    console.log(JSON.stringify({ environment, error: "no active university" }));
    return;
  }

  const nodes = await platformDb.academicNode.findMany({
    where: { universityId: university.id, isActive: true },
    select: { id: true, type: true, path: true, levels: true },
  });
  const departments = nodes.filter((node) => node.type === "DEPARTMENT");
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ancestorsOf = (nodeId: string): string[] => {
    const node = byId.get(nodeId);
    return (node?.path ?? "").split("/").filter(Boolean);
  };
  const rootOf = (nodeId: string): string => ancestorsOf(nodeId)[0] ?? nodeId;

  const [byAudience, byStatus, byOrganiser, future] = await Promise.all([
    platformDb.event.groupBy({ by: ["audienceKind"], where: { universityId: university.id }, _count: { _all: true } }),
    platformDb.event.groupBy({ by: ["status"], where: { universityId: university.id }, _count: { _all: true } }),
    platformDb.event.groupBy({ by: ["organiserKind"], where: { universityId: university.id }, _count: { _all: true } }),
    platformDb.event.count({ where: { universityId: university.id, endsAt: { gt: new Date() } } }),
  ]);

  const counts = (rows: Array<{ _count: { _all: number } } & Record<string, unknown>>, key: string) =>
    Object.fromEntries(rows.map((row) => [String(row[key]), row._count._all]));

  const first = departments[0];
  const firstRoot = first ? rootOf(first.id) : "";
  const sibling = departments.find((node) => node.id !== first?.id && rootOf(node.id) === firstRoot);
  const otherCollege = departments.find((node) => rootOf(node.id) !== firstRoot);

  const kinds: Array<{ label: string; node: (typeof departments)[number] | undefined }> = [
    { label: "department_first_level", node: first },
    { label: "department_second_level", node: first },
    { label: "sibling_department_same_college", node: sibling },
    { label: "other_college", node: otherCollege },
  ];

  const viewerCounts: Record<string, number | null> = {};
  for (const kind of kinds) {
    if (!kind.node) {
      viewerCounts[kind.label] = null;
      continue;
    }
    const level =
      kind.label === "department_second_level"
        ? [...kind.node.levels].sort((a, b) => a - b)[1] ?? kind.node.levels[0]
        : [...kind.node.levels].sort((a, b) => a - b)[0];
    if (!level) {
      viewerCounts[kind.label] = null;
      continue;
    }
    const viewer = viewerFor({
      universityId: university.id,
      timezone: university.timezone ?? "Africa/Lagos",
      ancestors: ancestorsOf(kind.node.id),
      departmentId: kind.node.id,
      level,
    });
    // The loader's first page is the hub's actual first paint; report that as
    // a page count rather than an unbounded total.
    const result = await listEvents(viewer, { tab: "for-you", limit: 30 });
    viewerCounts[kind.label] = result.events.length;
  }

  // A REMOVED event is invisible to every loader. When the staging hub is
  // empty, report the removal trail so the cause is provable rather than
  // inferred. No titles, usernames or ids leave this job: roles and counts only.
  const removed = await platformDb.event.findMany({
    where: { universityId: university.id, status: "REMOVED" },
    select: {
      id: true,
      organiserKind: true,
      audienceKind: true,
      createdById: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  const removedIds = removed.map((row) => row.id);
  const eventAudit = removedIds.length
    ? await platformDb.auditLog.findMany({
        where: { targetType: "Event", targetId: { in: removedIds } },
        orderBy: { createdAt: "asc" },
        select: { action: true, targetId: true, actorId: true, metadata: true, createdAt: true },
      })
    : [];
  const roleRows =
    removed.length || eventAudit.length
      ? await platformDb.roleAssignment.findMany({
          where: {
            userId: {
              in: [
                ...new Set([
                  ...removed.map((row) => row.createdById),
                  ...eventAudit.map((row) => row.actorId).filter((id): id is string => Boolean(id)),
                ]),
              ],
            },
          },
          select: { userId: true, role: true },
        })
      : [];
  const rolesByUser = new Map<string, string[]>();
  for (const row of roleRows) {
    const current = rolesByUser.get(row.userId) ?? [];
    current.push(row.role);
    rolesByUser.set(row.userId, current);
  }
  const actorRole = (userId: string | null): string => {
    if (!userId) return "system_or_deleted_actor";
    const roles = (rolesByUser.get(userId) ?? []).sort();
    return roles.length > 0 ? roles.join("|") : "STUDENT";
  };
  const previousStatus = (metadata: unknown): string | null => {
    if (!metadata || typeof metadata !== "object") return null;
    const value = (metadata as { previousStatus?: unknown }).previousStatus;
    return typeof value === "string" ? value : null;
  };
  const eventAuditActions: Record<string, number> = {};
  for (const row of eventAudit) {
    eventAuditActions[row.action] = (eventAuditActions[row.action] ?? 0) + 1;
  }

  console.log(
    JSON.stringify(
      {
        environment,
        eventsByAudienceKind: counts(byAudience, "audienceKind"),
        eventsByStatus: counts(byStatus, "status"),
        eventsByOrganiserKind: counts(byOrganiser, "organiserKind"),
        upcomingEvents: future,
        visibleFirstPageByViewerKind: viewerCounts,
        removedEvents: removed.map((row) => {
          const history = eventAudit.filter((entry) => entry.targetId === row.id);
          return {
            organiserKind: row.organiserKind,
            audienceKind: row.audienceKind,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            createdByRole: actorRole(row.createdById),
            auditActions: history.map((entry) => ({
              action: entry.action,
              actorRole: actorRole(entry.actorId),
              actorIsCreator: entry.actorId === row.createdById,
              createdAt: entry.createdAt.toISOString(),
              previousStatus: previousStatus(entry.metadata),
            })),
          };
        }),
        eventAuditActions,
        note: "Counts only; visibleFirstPageByViewerKind uses the Events hub loader with limit=30. removedEvents lists roles and audit actions, never names or ids.",
      },
      null,
      2,
    ),
  );
}

main()
  .then(() => platformDb.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : "diagnostic failed");
    await platformDb.$disconnect();
    process.exit(1);
  });
