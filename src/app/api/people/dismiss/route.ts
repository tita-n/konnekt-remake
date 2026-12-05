import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { dismissPerson } from "@/lib/services/follow";

export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const body = await readJson(request);
    if (typeof body.username !== "string") {
      return noStore({ error: "Choose a student." }, { status: 400 });
    }
    await dismissPerson(context.viewer, body.username);
    return noStore({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
