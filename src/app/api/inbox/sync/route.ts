import type { NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { getInboxSync } from "@/lib/services/inbox-sync";
import { rateLimit } from "@/lib/security/rate-limit";

/**
 * ETag polling endpoint. `If-None-Match` or `?cursor=` carrying the current
 * version returns 304 with no body, so a quiet inbox costs two indexed queries
 * and no JSON. Clients that fall back from realtime use this exact endpoint.
 */
export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const limit = await rateLimit("inboxSync", context.viewer.userId, { memoryOnly: true });
    if (!limit.success) {
      return noStore({ error: "Slow down for a moment." }, {
        status: 429,
        headers: { "Retry-After": String(limit.resetSeconds) },
      });
    }
    const url = new URL(request.url);
    const cursor = url.searchParams.get("cursor") ?? request.headers.get("if-none-match")?.replace(/^"|"$/g, "");
    const sync = await getInboxSync(context.viewer, cursor);
    if (!sync) {
      return new Response(null, {
        status: 304,
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
          ETag: `"${cursor}"`,
        },
      });
    }
    const response = noStore(sync);
    response.headers.set("ETag", `"${sync.version}"`);
    return response;
  } catch (error) {
    return apiError(error);
  }
}
