import { NextResponse, type NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { preparePrivateImage } from "@/lib/media/images";
import { deletePrivateImage, putPrivateImage, readLocalPrivateImage, signedPrivateUrl } from "@/lib/media/private-store";
import { getConversationPhoto, setGroupPhoto } from "@/lib/services/messaging";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const photo = await getConversationPhoto(context.viewer, id);
    const local = await readLocalPrivateImage(photo.publicId);
    if (local) {
      return new NextResponse(new Uint8Array(local), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store, max-age=0" },
      });
    }
    const signed = signedPrivateUrl(photo.publicId, 120);
    if (!signed) return NextResponse.json({ error: "That photo isn't available." }, { status: 404 });
    return NextResponse.redirect(signed, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const { id } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return noStore({ error: "Choose a photo first." }, { status: 400 });
    const prepared = await preparePrivateImage(Buffer.from(await file.arrayBuffer()), file.type);
    const publicId = await putPrivateImage(prepared.buffer, "messages/groups");
    try {
      await setGroupPhoto(context.viewer, id, publicId);
    } catch (error) {
      await deletePrivateImage(publicId);
      throw error;
    }
    return noStore({ photoUrl: `/api/conversations/${id}/photo` }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
