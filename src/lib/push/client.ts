"use client";

import { apiDelete, apiPost } from "@/lib/posts/client";

export type PushAvailability =
  | { state: "unsupported"; reason: string }
  | { state: "ios-needs-install"; reason: string }
  | { state: "needs-permission"; reason: string }
  | { state: "denied"; reason: string }
  | { state: "ready"; reason: null };

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushAvailability(): PushAvailability {
  if (typeof window === "undefined") return { state: "unsupported", reason: "Push needs a browser." };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { state: "unsupported", reason: "This browser can't show push notifications. In-app notifications still work." };
  }
  if (isIos() && !isStandalone()) {
    return {
      state: "ios-needs-install",
      reason: "On iPhone and iPad, add Konnekt to your Home Screen first (iOS 16.4 or later), then enable push from there.",
    };
  }
  if (Notification.permission === "denied") {
    return {
      state: "denied",
      reason: "Notifications are blocked for Konnekt in your browser settings. Turn them back on there to use push.",
    };
  }
  if (Notification.permission === "default") {
    return { state: "needs-permission", reason: "Allow notifications when your browser asks." };
  }
  return { state: "ready", reason: null };
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return navigator.serviceWorker.ready;
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

export async function enablePush(publicKey: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const availability = pushAvailability();
  if (availability.state === "unsupported" || availability.state === "ios-needs-install" || availability.state === "denied") {
    return { ok: false, error: availability.reason };
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      error:
        permission === "denied"
          ? "Notifications are blocked in your browser settings."
          : "Push stays off until you allow notifications.",
    };
  }
  const reg = await registration();
  const subscription =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    }));
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, error: "This device couldn't be registered for push." };
  }
  await apiPost("/api/notifications/push", {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    deviceClass: /Android/.test(navigator.userAgent) ? "android" : isIos() ? "ios" : "desktop",
  });
  return { ok: true };
}

/** Called from logout: remove the device subscription before the session ends. */
export async function disablePushOnThisDevice(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const subscription = await reg?.pushManager.getSubscription();
    if (!subscription) return;
    await apiDelete("/api/notifications/push", { endpoint: subscription.endpoint }).catch(() => undefined);
    await subscription.unsubscribe().catch(() => undefined);
  } catch {
    // The server-side logout still deletes every stored subscription.
  }
}
