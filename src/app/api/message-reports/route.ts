import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { reportMessages } from "@/lib/services/messaging";

export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const body = await readJson(request);
    if (
      typeof body.conversationId !== "string" ||
      !Array.isArray(body.messageIds) ||
      typeof body.reason !== "string"
    ) {
      return noStore({ error: "Choose the messages and a reason." }, { status: 400 });
    }
    const report = await reportMessages(
      context.viewer,
      body.conversationId,
      body.messageIds.filter((id): id is string => typeof id === "string"),
      body.reason,
      typeof body.details === "string" ? body.details : undefined,
    );
    return noStore(report, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
