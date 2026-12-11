import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { getApiActor } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { loadSocialViewer } from "@/lib/services/social";
import { unreadNotificationCount } from "@/lib/notifications/center";
import { rateLimit } from "@/lib/security/rate-limit";

/**
 * Bell count. Read-only, ETag/304, memory-only rate limit, never Redis: a bad
 * Redis day must not turn the bell into a 500. No notification content is
 * returned here, only a number.
 */
export async function GET(request: NextRequest) {
  const actor = await getApiActor();
  if (!actor) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  const viewer = await loadSocialViewer(actor.user).catch(() => null);
  if (!viewer) return Response.json({ count: 0 }, { headers: { "Cache-Control": "no-store" } });
  const limit = await rateLimit("notificationCount", viewer.userId);
  if (!limit.success) {
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store", "Retry-After": String(limit.resetSeconds) },
    });
  }
  const count = await unreadNotificationCount(tenantDb(viewer.universityId), viewer).catch(() => 0);
  const etag = `W/"${createHash("sha256").update(`${viewer.userId}:${count}`).digest("hex").slice(0, 24)}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "private, no-cache" } });
  }
  return Response.json({ count }, { headers: { ETag: etag, "Cache-Control": "private, no-cache" } });
}
