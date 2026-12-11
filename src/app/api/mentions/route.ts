import type { NextRequest } from "next/server";
import { searchMentionableUsers } from "@/lib/services/posts";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { rateLimit } from "@/lib/security/rate-limit";

export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const limit = await rateLimit("mentionSearch", context.viewer.userId, { memoryOnly: true });
    if (!limit.success) {
      return noStore({ error: "Slow down for a moment." }, {
        status: 429,
        headers: { "Retry-After": String(limit.resetSeconds) },
      });
    }
    const query = new URL(request.url).searchParams.get("q") ?? "";
    return noStore({ people: await searchMentionableUsers(context.viewer, query) });
  } catch (error) {
    return apiError(error);
  }
}
