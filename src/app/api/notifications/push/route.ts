import type { NextRequest } from "next/server";
import { apiError, noStore, readJson, socialApi } from "@/lib/api/social";
import { tenantDb } from "@/lib/db/tenant";
import { rateLimit } from "@/lib/security/rate-limit";
import {
  pushStatus,
  registerPushSubscription,
  removePushSubscription,
} from "@/lib/push/subscriptions";

export async function GET() {
  const context = await socialApi(processRequestAsGet());
  if ("response" in context) return context.response;
  const db = tenantDb(context.viewer.universityId);
  return noStore(await pushStatus(db, context.viewer.userId));
}

export async function POST(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  const limit = await rateLimit("pushSubscribe", context.viewer.userId);
  if (!limit.success) return noStore({ error: "Give it a moment, then try again." }, { status: 429 });
  try {
    const body = await readJson(request);
    const keys = body.keys as { p256dh?: unknown; auth?: unknown } | undefined;
    if (
      typeof body.endpoint !== "string" ||
      !keys ||
      typeof keys.p256dh !== "string" ||
      typeof keys.auth !== "string"
    ) {
      return noStore({ error: "That device couldn't be registered." }, { status: 400 });
    }
    const result = await registerPushSubscription(tenantDb(context.viewer.universityId), {
      universityId: context.viewer.universityId,
      userId: context.viewer.userId,
      subscription: {
        endpoint: body.endpoint,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
        deviceClass: typeof body.deviceClass === "string" ? body.deviceClass : undefined,
      },
    });
    if (!result.ok) {
      return noStore(
        { error: result.reason === "limit" ? "You've reached the device limit." : "That device couldn't be registered." },
        { status: 400 },
      );
    }
    return noStore({ ok: true, devices: result.devices });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: NextRequest) {
  const context = await socialApi(request, { mutation: true });
  if ("response" in context) return context.response;
  try {
    const body = await readJson(request);
    await removePushSubscription(
      tenantDb(context.viewer.universityId),
      context.viewer.userId,
      typeof body.endpoint === "string" ? body.endpoint : null,
    );
    return noStore({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}

/** GET carries no body; reuse the session/CSRF path without a request object. */
function processRequestAsGet(): Request {
  return new Request("http://localhost/api/notifications/push", { method: "GET" });
}
