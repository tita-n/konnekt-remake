import type { NextRequest } from "next/server";
import { noStore, readJson, socialApi } from "@/lib/api/social";
import { audienceTargeting } from "@/lib/domain/audience-permissions";
import { estimateAudienceReach } from "@/lib/services/audience";
import { tenantDb } from "@/lib/db/tenant";

/**
 * Reach is only ever returned to an actor who may actually target the scope.
 * It is a cheap indexed count and never widens what the composer offers.
 */
export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const body = await readJson(request);
    const path = Array.isArray(body.path)
      ? body.path.filter((segment): segment is string => typeof segment === "string")
      : [];
    const levels = Array.isArray(body.levels)
      ? body.levels.map(Number).filter((level) => Number.isInteger(level))
      : [];
    const decision = audienceTargeting(
      {
        viewerPath: context.viewer.studentPath,
        isPlatformAdmin: Boolean(context.viewer.contentLimitExempt),
        isUniversityAdmin: context.viewer.isUniversityAdmin,
        isOfficialStaff: Boolean(context.viewer.isOfficialStaff),
        officerScopePaths: context.viewer.officerScopePaths ?? [],
      },
      { path, levels },
      { surface: "post" },
    );
    if (!decision.allowed) return noStore({ error: "Not available." }, { status: 403 });
    const reach = await estimateAudienceReach({
      db: tenantDb(context.viewer.universityId),
      path,
      levels,
    });
    return noStore({ reach }, { status: 200 });
  } catch {
    return noStore({ error: "Could not estimate that audience." }, { status: 400 });
  }
}
