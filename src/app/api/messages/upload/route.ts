import type { NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { preparePrivateImage } from "@/lib/media/images";
import { putPrivateImage } from "@/lib/media/private-store";
import { rateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const limit = await rateLimit("messageUpload", context.viewer.userId);
    if (!limit.success) return noStore({ error: "Too many image uploads. Try again later." }, { status: 429 });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return noStore({ error: "Choose an image first." }, { status: 400 });
    const prepared = await preparePrivateImage(Buffer.from(await file.arrayBuffer()), file.type);
    const publicId = await putPrivateImage(prepared.buffer, "messages");
    return noStore(
      {
        publicId,
        width: prepared.width,
        height: prepared.height,
        bytes: prepared.buffer.byteLength,
      },
      { status: 201 },
    );
  } catch (error) {
    return apiError(error);
  }
}
