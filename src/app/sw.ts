/// <reference lib="webworker" />
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/**
 * App-shell service worker with a deliberately narrow cache.
 *
 * Cached: hashed build assets, static icons/fonts and the offline shell.
 * Never cached: API responses, RSC payloads, HTML documents other than the
 * precached offline page, and anything carrying a session. The per-user feed
 * lives in IndexedDB instead, where it is namespaced by account and deleted on
 * logout.
 */
const STATIC_DESTINATIONS = new Set(["style", "script", "font", "image"]);

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  disableDevLogs: true,
  runtimeCaching: [
    {
      matcher: ({ url }) => url.pathname.startsWith("/api/"),
      handler: new NetworkOnly(),
    },
    {
      // Every navigation is network-only; the offline fallback below is the
      // only HTML the worker serves, and it contains no account data.
      matcher: ({ request }) => request.mode === "navigate" || request.destination === "document",
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ url, request }) =>
        url.pathname.startsWith("/_next/static/") ||
        url.pathname.startsWith("/icons/") ||
        (STATIC_DESTINATIONS.has(request.destination) && !url.pathname.startsWith("/uploads/")),
      handler: new CacheFirst({ cacheName: "konnekt-static" }),
    },
  ],
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher: ({ request }) => request.destination === "document",
      },
    ],
  },
});

serwist.addEventListeners();

/**
 * Web Push. The payload is already filtered by the server: a type, a short
 * title, a target id and (only with previews enabled) a short body. Nothing is
 * cached, and the click handler never trusts the URL's origin.
 */
self.addEventListener("push", (event: PushEvent) => {
  event.waitUntil(
    (async () => {
      let data: { type?: string; title?: string; url?: string; preview?: string; tag?: string; critical?: boolean } = {};
      try {
        data = event.data ? (event.data.json() as typeof data) : {};
      } catch {
        data = {};
      }
      const title = typeof data.title === "string" && data.title ? data.title : "Konnekt";
      const body = typeof data.preview === "string" ? data.preview : "Tap to open Konnekt.";
      await self.registration.showNotification(title, {
        body,
        icon: "/icons/icon-192.png",
        badge: "/icons/favicon-32.png",
        tag: typeof data.tag === "string" ? data.tag : "konnekt",
        data: { url: typeof data.url === "string" ? data.url : "/notifications" },
      });
      // Badging is progressive: unsupported browsers simply skip it.
      const badge = (navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void> }).setAppBadge;
      if (badge) {
        try {
          const response = await fetch("/api/notifications/count", { credentials: "same-origin" });
          if (response.ok) {
            const json = (await response.json()) as { count?: number };
            if (typeof json.count === "number") await badge.call(navigator, Math.min(json.count, 99));
          }
        } catch {
          await badge.call(navigator, 1);
        }
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const raw = (event.notification.data as { url?: string } | undefined)?.url;
  // Same-origin, rooted paths only. Never open an attacker-supplied URL.
  const url = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/notifications";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await (client as WindowClient).navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

self.addEventListener("message", (event: ExtendableMessageEvent) => {
  if (event.data?.type !== "KONNEKT_CLEAR_CACHES") return;
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
    })(),
  );
});
