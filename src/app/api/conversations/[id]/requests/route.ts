import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import {
  acceptGroupInvite,
  acceptRequest,
  blockRequestSender,
  declineRequest,
} from "@/lib/services/messaging";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    if (body.action === "accept") {
      if (body.invite === true) await acceptGroupInvite(context.viewer, id);
      else await acceptRequest(context.viewer, id);
    } else if (body.action === "decline") {
      await declineRequest(context.viewer, id);
    } else if (body.action === "block") {
      await blockRequestSender(context.viewer, id);
    } else {
      return noStore({ error: "Choose accept, decline or block." }, { status: 400 });
    }
    return noStore({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
