import type { NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { listMessageSuggestions } from "@/lib/services/messaging";

export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    return noStore(await listMessageSuggestions(context.viewer));
  } catch (error) {
    return apiError(error);
  }
}
