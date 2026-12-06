import { after, type NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { publishMessagePointer } from "@/lib/realtime/gateway";
import { pointerRecipients, sendMessage } from "@/lib/services/messaging";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const body = await readJson(request);
    if (typeof body.clientMessageId !== "string" || body.clientMessageId.length < 8 || body.clientMessageId.length > 100) {
      return noStore({ error: "A client message id is required." }, { status: 400 });
    }
    const message = await sendMessage(context.viewer, id, {
      clientMessageId: body.clientMessageId,
      body: typeof body.body === "string" ? body.body : null,
      kind: body.kind === "IMAGE" ? "IMAGE" : "TEXT",
      mediaPublicId: typeof body.mediaPublicId === "string" ? body.mediaPublicId : null,
      replyToMessageId: typeof body.replyToMessageId === "string" ? body.replyToMessageId : null,
    });
    // Pointer-only push after the response: recipients refetch through the
    // authenticated API, and a transport failure cannot fail the send.
    after(async () => {
      try {
        const { seq, recipientIds } = await pointerRecipients(context.viewer, id);
        if (recipientIds.length === 0) return;
        await publishMessagePointer(recipientIds, {
          type: "message",
          conversationId: id,
          seq,
          sentAt: new Date().toISOString(),
          hint: "m",
        });
      } catch {
        // The polling sync is the delivery safety net.
      }
    });
    return noStore({ message }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
