import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { toggleReaction } from "@/lib/services/messaging";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    if (typeof body.emoji !== "string") return noStore({ error: "Choose a reaction." }, { status: 400 });
    return noStore(await toggleReaction(context.viewer, id, body.emoji));
  } catch (error) {
    return apiError(error);
  }
}
