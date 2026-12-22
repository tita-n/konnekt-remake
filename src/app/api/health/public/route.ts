import { NextResponse } from "next/server";
// Health is infrastructure: it must check the unscoped connection directly.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { publicHealthPayload } from "@/lib/observability/public-health";
import { probeWithin } from "@/lib/observability/health-probe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Minimal liveness for an external uptime monitor. It exposes only a status
 * and the build id. The detailed operator health check lives at /api/health.
 */
export async function GET(): Promise<NextResponse> {
  const databaseReachable = await probeWithin(async () => {
    await platformDb.$queryRaw`SELECT 1`;
    return true;
  }, false);

  return NextResponse.json(publicHealthPayload(databaseReachable), {
    status: databaseReachable ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
