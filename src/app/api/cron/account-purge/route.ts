import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
// Cron infrastructure must enumerate universities before entering tenant scope.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { purgeDueAccounts } from "@/lib/services/account-purge";
import { sweepRetention } from "@/lib/services/retention";
import { rateLimit } from "@/lib/security/rate-limit";

function secretMatches(provided: string | null): boolean {
  const expected = process.env.ACCOUNT_PURGE_SECRET;
  if (!expected) return process.env.NODE_ENV !== "production";
  if (!provided) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

async function run(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const limit = await rateLimit("accountPurgeCron", ip);
  if (!limit.success) {
    return Response.json({ error: "Too many requests." }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  const header = request.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  const provided = bearer ?? new URL(request.url).searchParams.get("secret");
  if (!secretMatches(provided)) {
    return Response.json({ error: "Not authorised." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const universities = await platformDb.university.findMany({ select: { id: true } });
  let purged = 0;
  for (const university of universities) {
    const result = await purgeDueAccounts(tenantDb(university.id));
    purged += result.purged;
  }
  // The daily retention sweep rides the existing purge schedule; there is no
  // second cron to configure or forget.
  const retention = await sweepRetention();
  return Response.json({ purged, retention }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
