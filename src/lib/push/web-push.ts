import "server-only";
import webpush from "web-push";
import { createHash } from "node:crypto";
import { decryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { TenantClient } from "@/lib/db/tenant";

/**
 * Standard Web Push over VAPID. There is no vendor SDK, no per-message fee and
 * no third party holding the endpoint list. Payloads are encrypted by the
 * Web Push protocol; this module never logs a payload or an endpoint.
 */

let configured: boolean | null = null;

export function pushConfigured(): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

function ensureConfigured(): void {
  if (configured === null) {
    if (pushConfigured()) {
      webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_KEY!);
      configured = true;
    } else {
      configured = false;
    }
  }
  if (!configured) throw new Error("Push is not configured");
}

export function endpointHash(endpoint: string): string {
  return createHash("sha256").update(endpoint, "utf8").digest("hex");
}

export interface StoredSubscription {
  id: string;
  endpoint: string;
  keysEncrypted: string;
}

export type PushOutcome = "sent" | "pruned" | "failed" | "skipped";

export async function sendPushToSubscription(
  subscription: StoredSubscription,
  payload: unknown,
  options: { tag: string; ttlSeconds?: number; urgency?: "very-low" | "low" | "normal" | "high" },
): Promise<PushOutcome> {
  if (!pushConfigured()) return "skipped";
  ensureConfigured();
  let keys: { p256dh?: string; auth?: string };
  try {
    keys = JSON.parse(decryptSecret(subscription.keysEncrypted));
  } catch {
    return "failed";
  }
  if (!keys.p256dh || !keys.auth) return "failed";
  try {
    await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
      JSON.stringify(payload),
      {
        TTL: options.ttlSeconds ?? 60 * 60,
        urgency: options.urgency ?? "normal",
        // A newer push for the same thing replaces the older one.
        headers: { Topic: options.tag.slice(0, 32) },
      },
    );
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "pruned";
    return "failed";
  }
}

/** Store the delivery counters the admin platform page reads. */
export async function recordDelivery(
  db: TenantClient,
  universityId: string,
  outcomes: PushOutcome[],
): Promise<void> {
  const rows = outcomes
    .filter((outcome): outcome is "sent" | "failed" | "pruned" => outcome !== "skipped")
    .map((status) => ({ universityId, status: status.toUpperCase() as "SENT" | "FAILED" | "PRUNED" }));
  if (rows.length === 0) return;
  await db.pushDelivery.createMany({ data: rows });
}
