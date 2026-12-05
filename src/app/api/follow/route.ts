import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { setFollow } from "@/lib/services/follow";

export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const body = await readJson(request);
    if (typeof body.username !== "string" || typeof body.follow !== "boolean") {
      return noStore({ error: "Choose a student to follow or unfollow." }, { status: 400 });
    }
    const result = await setFollow(context.viewer, {
      username: body.username,
      follow: body.follow,
    });
    return noStore(result);
  } catch (error) {
    return apiError(error);
  }
}
