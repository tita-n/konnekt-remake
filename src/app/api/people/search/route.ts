import type { NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { searchPeople } from "@/lib/services/follow";

export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    const people = await searchPeople(context.viewer, q);
    return noStore({ people });
  } catch (error) {
    return apiError(error);
  }
}
