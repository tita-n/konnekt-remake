import "server-only";
import type { TenantClient } from "@/lib/db/tenant";
import { encryptSecret } from "@/lib/crypto";
import { endpointHash, pushConfigured, recordDelivery, sendPushToSubscription } from "./web-push";
import { env } from "@/lib/env";

const MAX_SUBSCRIPTIONS_PER_USER = 5;

/**
 * Only real push services are accepted. A forged endpoint pointing at an
 * internal host must never become an outbound request from our server.
 */
const ALLOWED_PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
  "push.apple.com",
  "notify.windows.com",
  "wns.windows.com",
];

export function validPushEndpoint(endpoint: string): boolean {
  if (typeof endpoint !== "string" || endpoint.length < 20 || endpoint.length > 4096) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_PUSH_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export interface SubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceClass?: string;
}

export async function registerPushSubscription(
  db: TenantClient,
  input: { universityId: string; userId: string; subscription: SubscriptionInput },
): Promise<{ ok: true; devices: number } | { ok: false; reason: "invalid" | "limit" }> {
  const { endpoint, keys } = input.subscription;
  if (!validPushEndpoint(endpoint) || !keys?.p256dh || !keys.auth) return { ok: false, reason: "invalid" };
  if (keys.p256dh.length > 200 || keys.auth.length > 100) return { ok: false, reason: "invalid" };
  const hash = endpointHash(endpoint);
  const existing = await db.pushSubscription.findFirst({ where: { userId: input.userId, endpointHash: hash } });
  const data = {
    endpoint,
    keysEncrypted: encryptSecret(JSON.stringify({ p256dh: keys.p256dh, auth: keys.auth })),
    deviceClass: (input.subscription.deviceClass ?? "unknown").slice(0, 20),
    failureCount: 0,
  };
  if (existing) {
    await db.pushSubscription.update({ where: { id: existing.id }, data });
  } else {
    const count = await db.pushSubscription.count({ where: { userId: input.userId } });
    if (count >= MAX_SUBSCRIPTIONS_PER_USER) {
      const oldest = await db.pushSubscription.findFirst({
        where: { userId: input.userId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      if (oldest) await db.pushSubscription.delete({ where: { id: oldest.id } });
    }
    await db.pushSubscription.create({
      data: {
        universityId: input.universityId,
        userId: input.userId,
        endpointHash: hash,
        ...data,
      },
    });
  }
  return { ok: true, devices: await db.pushSubscription.count({ where: { userId: input.userId } }) };
}

export async function removePushSubscription(
  db: TenantClient,
  userId: string,
  endpoint?: string | null,
): Promise<void> {
  if (endpoint) {
    await db.pushSubscription.deleteMany({ where: { userId, endpointHash: endpointHash(endpoint) } });
  } else {
    await db.pushSubscription.deleteMany({ where: { userId } });
  }
}

export async function pushStatus(db: TenantClient, userId: string): Promise<{ configured: boolean; devices: number; publicKey: string | null }> {
  const devices = await db.pushSubscription.count({ where: { userId } });
  return {
    configured: pushConfigured(),
    devices,
    publicKey: pushConfigured() ? env.VAPID_PUBLIC_KEY ?? null : null,
  };
}

/** A test push contains no notification content: one type and one title. */
export async function sendTestPush(db: TenantClient, universityId: string, userId: string): Promise<{ sent: number }> {
  if (!pushConfigured()) return { sent: 0 };
  const subscriptions = await db.pushSubscription.findMany({
    where: { userId, failureCount: { lt: 5 } },
    select: { id: true, endpoint: true, keysEncrypted: true },
    take: MAX_SUBSCRIPTIONS_PER_USER,
  });
  let sent = 0;
  const outcomes: Array<"sent" | "failed" | "pruned"> = [];
  for (const subscription of subscriptions) {
    const outcome = await sendPushToSubscription(
      subscription,
      { type: "TEST", title: "Konnekt test notification", targetType: "None", targetId: "test", url: "/settings/notifications", critical: false },
      { tag: "konnekt-test" },
    );
    if (outcome === "skipped") continue;
    outcomes.push(outcome);
    if (outcome === "sent") sent += 1;
  }
  await recordDelivery(db, universityId, outcomes);
  return { sent };
}

export { MAX_SUBSCRIPTIONS_PER_USER };
