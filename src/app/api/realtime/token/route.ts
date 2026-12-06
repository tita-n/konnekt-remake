import type { NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { issueRealtimeToken } from "@/lib/realtime/gateway";
import { rateLimit } from "@/lib/security/rate-limit";

/**
 * Short-lived, subscribe-only token for the caller's own inbox channel. When
 * the transport is unavailable (unconfigured, breaker open, or Ably refusing)
 * this answers 200 with `mode: "polling"` so the client simply polls; it is
 * never an error the UI has to surface.
 */
export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const limit = await rateLimit("realtimeToken", context.viewer.userId);
    if (!limit.success) {
      return noStore({ error: "Too many realtime sessions. Try again shortly." }, {
        status: 429,
        headers: { "Retry-After": String(limit.resetSeconds) },
      });
    }
    const issued = await issueRealtimeToken(context.viewer.userId);
    return noStore(issued);
  } catch (error) {
    return apiError(error);
  }
}
