import type { NextRequest } from "next/server";
import { getFeed } from "@/lib/services/posts";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import type { FeedFilter } from "@/lib/posts/types";
import { parseFeedFilter } from "@/lib/domain/posts";
import { withPerfTrace } from "@/lib/perf/trace";

export function GET(request: NextRequest) {
  return withPerfTrace(request, () => feedRoute(request));
}

async function feedRoute(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const url = new URL(request.url);
    const filter = parseFeedFilter(url.searchParams.get("filter")) as FeedFilter;
    const page = await getFeed(context.viewer, filter, url.searchParams.get("cursor"));
    return noStore(page);
  } catch (error) {
    return apiError(error);
  }
}
