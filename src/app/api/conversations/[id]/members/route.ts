import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import {
  addGroupMembers,
  getGroupMembers,
  removeGroupMember,
  setGroupAdmin,
  transferOwnership,
} from "@/lib/services/messaging";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    return noStore({ members: await getGroupMembers(context.viewer, id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    if (body.action === "transfer" && typeof body.userId === "string") {
      await transferOwnership(context.viewer, id, body.userId);
      return noStore({ ok: true });
    }
    if (body.action === "admin" && typeof body.userId === "string") {
      await setGroupAdmin(context.viewer, id, body.userId, Boolean(body.admin));
      return noStore({ ok: true });
    }
    if (!Array.isArray(body.usernames)) {
      return noStore({ error: "Choose people to add." }, { status: 400 });
    }
    return noStore(
      await addGroupMembers(
        context.viewer,
        id,
        body.usernames.filter((item): item is string => typeof item === "string"),
      ),
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const userId = new URL(request.url).searchParams.get("userId");
    if (!userId) return noStore({ error: "Choose a member." }, { status: 400 });
    await removeGroupMember(context.viewer, id, userId);
    return noStore({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
