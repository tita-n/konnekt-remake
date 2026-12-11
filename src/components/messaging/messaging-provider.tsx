"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ConversationSummary, InboxSync } from "@/lib/messaging/client-types";
import { REALTIME_IDLE_TIMEOUT_MS } from "@/lib/realtime/lifecycle";
import { flushMessageOutbox, readClientCache, writeClientCache } from "@/lib/offline/store";

export interface MessagePointer {
  conversationId: string;
  seq: number;
  /** Changes even when two pointers carry the same seq. */
  nonce: number;
}

interface MessagingContextValue {
  userId: string;
  chats: ConversationSummary[];
  requests: ConversationSummary[];
  unread: number;
  mode: "ably" | "polling" | "connecting";
  online: boolean;
  pointer: MessagePointer | null;
  /** Seconds until inbox polling may retry after a read rate limit. */
  syncRetryAfter: number | null;
  refresh: () => Promise<void>;
}

const MessagingContext = createContext<MessagingContextValue | null>(null);

export function useMessaging(): MessagingContextValue {
  const value = useContext(MessagingContext);
  if (!value) throw new Error("useMessaging must be used inside MessagingProvider");
  return value;
}

async function fetchToken(): Promise<{ mode: "ably" | "polling"; token?: string }> {
  const response = await fetch("/api/realtime/token", { headers: { Accept: "application/json" } });
  if (!response.ok) return { mode: "polling" };
  return (await response.json()) as { mode: "ably" | "polling"; token?: string };
}

export function MessagingProvider({
  userId,
  universityId,
  initialChats,
  initialRequests,
  initialVersion,
  children,
}: {
  userId: string;
  universityId: string;
  initialChats: ConversationSummary[];
  initialRequests: ConversationSummary[];
  initialVersion?: string;
  children: React.ReactNode;
}) {
  const [chats, setChats] = useState(initialChats);
  const [requests, setRequests] = useState(initialRequests);
  const [unread, setUnread] = useState(() => initialChats.reduce((total, row) => total + row.unread, 0));
  const [mode, setMode] = useState<"ably" | "polling" | "connecting">("connecting");
  const [online, setOnline] = useState(true);
  const [syncRetryAfter, setSyncRetryAfter] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [pointer, setPointer] = useState<MessagePointer | null>(null);
  const pointerCount = useRef(0);
  const cursor = useRef<string | undefined>(initialVersion);
  const inFlight = useRef(false);

  const apply = useCallback(
    (data: InboxSync) => {
      cursor.current = data.version;
      setChats(data.chats);
      setRequests(data.requests);
      setUnread(data.unread);
      void writeClientCache(userId, universityId, "inbox", "all", data, "v1");
    },
    [universityId, userId],
  );

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const query = cursor.current ? `?cursor=${encodeURIComponent(cursor.current)}` : "";
      const response = await fetch(`/api/inbox/sync${query}`, { headers: { Accept: "application/json" } });
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after"));
        setSyncRetryAfter(Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60);
        return;
      }
      if (response.status === 304) {
        setSyncRetryAfter(null);
        return;
      }
      if (!response.ok) return;
      setSyncRetryAfter(null);
      apply((await response.json()) as InboxSync);
    } catch {
      // Offline: keep the cached inbox on screen.
    } finally {
      inFlight.current = false;
    }
  }, [apply]);

  // Hydrate from the account-scoped cache only when the server had nothing newer.
  useEffect(() => {
    void writeClientCache(
      userId,
      universityId,
      "inbox",
      "all",
      { version: initialVersion ?? "", chats: initialChats, requests: initialRequests, unread } satisfies InboxSync,
      "v1",
    );
    void readClientCache<InboxSync>(userId, universityId, "inbox", "all", "v1").then((entry) => {
      if (!entry || !entry.data.version) return;
      if (!cursor.current) {
        apply(entry.data);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, universityId]);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // The gateway is only held while the inbox is visible and recently used.
  // Hidden or idle for a minute closes it; the polling loop remains the safety
  // net and wakes the connection again on the next interaction.
  useEffect(() => {
    let idleTimer = 0;
    let hiddenTimer = 0;
    let lastActivity = Date.now();

    const armIdle = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        if (!document.hidden && Date.now() - lastActivity >= REALTIME_IDLE_TIMEOUT_MS) {
          setActive(false);
        }
      }, REALTIME_IDLE_TIMEOUT_MS);
    };

    const wake = () => {
      lastActivity = Date.now();
      if (document.visibilityState === "visible" && navigator.onLine) setActive(true);
      armIdle();
    };

    const onActivity = () => {
      if (!document.hidden) wake();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = window.setTimeout(() => setActive(false), REALTIME_IDLE_TIMEOUT_MS);
      } else {
        window.clearTimeout(hiddenTimer);
        wake();
      }
    };

    const onOnline = () => wake();
    const onOffline = () => setActive(false);
    const activityEvents = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"];
    activityEvents.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if (document.visibilityState === "visible" && navigator.onLine) wake();
    else armIdle();

    return () => {
      activityEvents.forEach((name) => window.removeEventListener(name, onActivity));
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearTimeout(idleTimer);
      window.clearTimeout(hiddenTimer);
    };
  }, []);

  const drain = useCallback(async () => {
    if (!navigator.onLine) return;
    const result = await flushMessageOutbox(userId).catch(() => ({ sent: 0, failed: 0 }));
    if (result.sent > 0) {
      window.dispatchEvent(new CustomEvent("konnekt:outbox-changed"));
      await refresh();
    }
  }, [refresh, userId]);

  useEffect(() => {
    void drain();
    const onOnline = () => void drain();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void drain();
        void refresh();
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [drain, refresh]);

  useEffect(() => {
    if (!active) {
      setMode("polling");
      return;
    }
    let cancelled = false;
    let close: (() => void) | null = null;

    (async () => {
      setMode("connecting");
      const issued = await fetchToken();
      if (cancelled) return;
      if (issued.mode !== "ably" || !issued.token) {
        setMode("polling");
        return;
      }
      try {
        const { createClient, WebSocketTransport, FetchRequest, Http } = await import("@ably/pubsub-device/modular");
        if (cancelled) return;
        const client = createClient({
          plugins: { WebSocketTransport, FetchRequest, Http } as never,
          authCallback: async (_params, callback) => {
            try {
              const next = await fetchToken();
              if (next.mode === "ably" && next.token) callback(null, next.token);
              else callback({ name: "RealtimeError", code: 40101, statusCode: 401, message: "Realtime token unavailable" }, null);
            } catch {
              callback({ name: "RealtimeError", code: 40100, statusCode: 401, message: "Realtime token unavailable" }, null);
            }
          },
        });
        close = () => client.close();
        client.connection.on("connected", () => setMode("ably"));
        client.connection.on("disconnected", () => setMode("polling"));
        client.connection.on("failed", () => setMode("polling"));
        client.connection.on("suspended", () => setMode("polling"));
        const channel = client.channels.get(`inbox:${userId}`);
        await channel.subscribe((message) => {
          const data = message.data as { conversationId?: unknown; seq?: unknown } | null;
          if (data && typeof data.conversationId === "string" && typeof data.seq === "number" && Number.isFinite(data.seq)) {
            pointerCount.current += 1;
            setPointer({ conversationId: data.conversationId, seq: data.seq, nonce: pointerCount.current });
          }
          void refresh();
        });
        if (cancelled) client.close();
      } catch {
        setMode("polling");
      }
    })();

    return () => {
      cancelled = true;
      close?.();
    };
  }, [active, refresh, userId]);

  // Polling cadence. Foreground only; 30s idle inbox, faster only inside an
  // open thread, which asks for its own refresh.
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void refresh();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const value = useMemo(
    () => ({ userId, chats, requests, unread, mode, online, pointer, syncRetryAfter, refresh }),
    [userId, chats, requests, unread, mode, online, pointer, syncRetryAfter, refresh],
  );

  return <MessagingContext.Provider value={value}>{children}</MessagingContext.Provider>;
}
