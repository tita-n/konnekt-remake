import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { getConversationMessages, setConversationFlag, updateGroup } from "@/lib/services/messaging";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const searchParams = new URL(request.url).searchParams;
    const cursorRaw = searchParams.get("cursor");
    const cursor = cursorRaw && /^\d+$/.test(cursorRaw) ? Number(cursorRaw) : null;
    const afterRaw = searchParams.get("afterSeq");
    const afterSeq = afterRaw && /^\d+$/.test(afterRaw) ? Number(afterRaw) : null;
    return noStore(await getConversationMessages(context.viewer, id, cursor, afterSeq));
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    if (body.name !== undefined || body.photoPublicId !== undefined) {
      await updateGroup(context.viewer, id, {
        ...(body.name !== undefined ? { name: typeof body.name === "string" ? body.name : "" } : {}),
        ...(body.photoPublicId !== undefined
          ? { photoPublicId: typeof body.photoPublicId === "string" ? body.photoPublicId : null }
          : {}),
      });
    }
    if (body.archived !== undefined || body.pinned !== undefined || body.muteHours !== undefined) {
      const muteHours = typeof body.muteHours === "number" ? body.muteHours : undefined;
      await setConversationFlag(context.viewer, id, {
        ...(body.archived !== undefined ? { archived: Boolean(body.archived) } : {}),
        ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
        ...(muteHours !== undefined
          ? { mutedUntil: muteHours > 0 ? new Date(Date.now() + Math.min(muteHours, 24 * 30) * 3_600_000) : null }
          : {}),
      });
    }
    return noStore({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
