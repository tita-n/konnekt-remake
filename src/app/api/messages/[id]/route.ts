import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { deleteMessage, editMessage } from "@/lib/services/messaging";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    const message = await editMessage(context.viewer, id, body.body);
    return noStore({ message });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const scope = new URL(request.url).searchParams.get("scope") === "all" ? "all" : "me";
    await deleteMessage(context.viewer, id, scope);
    return noStore({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
