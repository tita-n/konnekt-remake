import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { createGroup, listConversations, startDirectConversation } from "@/lib/services/messaging";

export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const box = new URL(request.url).searchParams.get("box") === "requests" ? "requests" : "chats";
    return noStore({ conversations: await listConversations(context.viewer, box) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const body = await readJson(request);
    if (body.type === "GROUP") {
      if (typeof body.name !== "string" || !Array.isArray(body.memberUsernames)) {
        return noStore({ error: "Give the group a name and choose its members." }, { status: 400 });
      }
      const result = await createGroup(context.viewer, {
        name: body.name,
        memberUsernames: body.memberUsernames.filter((item): item is string => typeof item === "string"),
        photoPublicId: typeof body.photoPublicId === "string" ? body.photoPublicId : null,
      });
      return noStore(result, { status: 201 });
    }
    if (typeof body.username !== "string") {
      return noStore({ error: "Choose a student to message." }, { status: 400 });
    }
    return noStore(await startDirectConversation(context.viewer, body.username));
  } catch (error) {
    return apiError(error);
  }
}
