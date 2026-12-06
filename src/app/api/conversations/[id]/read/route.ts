import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { markRead } from "@/lib/services/messaging";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    const seq = typeof body.seq === "number" && Number.isFinite(body.seq) ? body.seq : 0;
    return noStore(await markRead(context.viewer, id, seq));
  } catch (error) {
    return apiError(error);
  }
}
