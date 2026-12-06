import { NextResponse, type NextRequest } from "next/server";
import { apiError, socialApi } from "@/lib/api/social";
import { readLocalPrivateImage, signedPrivateUrl } from "@/lib/media/private-store";
import { getMessageMedia } from "@/lib/services/messaging";

export const runtime = "nodejs";

/** Membership is checked on every access; the signed URL expires in 120s. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const media = await getMessageMedia(context.viewer, id);
    const local = await readLocalPrivateImage(media.publicId);
    if (local) {
      return new NextResponse(new Uint8Array(local), {
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const signed = signedPrivateUrl(media.publicId, 120);
    if (!signed) return NextResponse.json({ error: "That image isn't available." }, { status: 404 });
    return NextResponse.redirect(signed, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch (error) {
    return apiError(error);
  }
}
