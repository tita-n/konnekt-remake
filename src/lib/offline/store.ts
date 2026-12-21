"use client";

import type { PostView } from "@/lib/posts/types";
import { csrfToken } from "@/lib/posts/client";

/**
 * Per-account offline storage. Every key is namespaced by user id, the whole
 * database and all Cache Storage entries are deleted on logout, and nothing is
 * written for anonymous visitors. This is what keeps a shared phone from
 * leaking one student's feed to the next.
 */
const DB_NAME = "konnekt-offline";
const DB_VERSION = 5;
const FEED_STORE = "feeds";
const OUTBOX_STORE = "outbox";
const CHECKIN_STORE = "checkins";
const DRAFT_STORE = "drafts";
const CLIENT_CACHE_STORE = "client-cache";
const MESSAGE_OUTBOX_STORE = "message-outbox";

export interface CachedFeed {
  userId: string;
  filter: string;
  savedAt: string;
  posts: PostView[];
}

/**
 * A local-first composer snapshot. Namespaced by user id and never sent whole
 * to the server (blobs stay on the device).
 */
export interface LocalDraft {
  key: string;
  userId: string;
  clientDraftId: string;
  contextKey: string;
  type: "POST" | "QUESTION" | "POLL";
  version: number;
  clientUpdatedAt: string;
  payload: Record<string, unknown>;
  audience: Record<string, unknown>;
  /** Selected images that have not finished uploading yet. */
  blobs?: Blob[];
}

export interface OutboxItem {
  id: string;
  userId: string;
  createdAt: string;
  attempts: number;
  status: "sending" | "failed";
  error?: string;
  payload: Record<string, unknown>;
}

/**
 * A scan captured on a staff device. `id` is the clientScanId sent to the
 * server, so replaying the same row can never check a student in twice. Rows
 * are deleted only after the server confirms the scan or a duplicate.
 */
/**
 * A queued message. `id` is also the clientMessageId, so replaying a queued
 * send is idempotent on the server and can never double-post.
 */
export interface MessageOutboxItem {
  id: string;
  userId: string;
  conversationId: string;
  createdAt: string;
  attempts: number;
  status: "pending" | "failed";
  error?: string;
  payload: { body: string | null; kind: "TEXT" | "IMAGE"; mediaPublicId: string | null; replyToMessageId: string | null };
}

export interface QueuedCheckIn {
  id: string;
  eventId: string;
  method: "QR" | "MANUAL";
  code?: string;
  userId?: string;
  createdAt: string;
  attempts: number;
  status: "pending" | "failed";
  error?: string;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FEED_STORE)) db.createObjectStore(FEED_STORE, { keyPath: "userId" });
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) db.createObjectStore(OUTBOX_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(CHECKIN_STORE)) db.createObjectStore(CHECKIN_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(DRAFT_STORE)) db.createObjectStore(DRAFT_STORE, { keyPath: "key" });
      if (!db.objectStoreNames.contains(CLIENT_CACHE_STORE)) {
        db.createObjectStore(CLIENT_CACHE_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(MESSAGE_OUTBOX_STORE)) {
        db.createObjectStore(MESSAGE_OUTBOX_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const transaction = db.transaction(storeName, mode);
    const request = run(transaction.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    transaction.oncomplete = () => db.close();
  });
}

export interface ClientCacheEntry<T = unknown> {
  key: string;
  userId: string;
  universityId: string;
  schemaVersion: number;
  savedAt: string;
  data: T;
}

export const CLIENT_CACHE_SCHEMA = 1;

/**
 * Account-scoped tab cache. The key always includes the account and university,
 * so a shared browser cannot read another account's entry even before logout
 * clears storage. `variant` is the tab/filter.
 */
export function clientCacheKey(
  userId: string,
  universityId: string,
  resource: string,
  variant = "default",
  scopeVersion = "",
): string {
  return `v${CLIENT_CACHE_SCHEMA}:${userId}:${universityId}:${resource}:${variant}:${scopeVersion}`;
}

export async function readClientCache<T>(
  userId: string,
  universityId: string,
  resource: string,
  variant = "default",
  scopeVersion = "",
): Promise<ClientCacheEntry<T> | null> {
  const key = clientCacheKey(userId, universityId, resource, variant, scopeVersion);
  const row = await withStore<ClientCacheEntry<T> | undefined>(CLIENT_CACHE_STORE, "readonly", (store) =>
    store.get(key),
  );
  if (!row || row.userId !== userId || row.universityId !== universityId) return null;
  if (row.schemaVersion !== CLIENT_CACHE_SCHEMA) return null;
  return row;
}

export async function writeClientCache<T>(
  userId: string,
  universityId: string,
  resource: string,
  variant: string,
  data: T,
  scopeVersion = "",
): Promise<void> {
  await withStore<IDBValidKey>(CLIENT_CACHE_STORE, "readwrite", (store) =>
    store.put({
      key: clientCacheKey(userId, universityId, resource, variant, scopeVersion),
      userId,
      universityId,
      schemaVersion: CLIENT_CACHE_SCHEMA,
      savedAt: new Date().toISOString(),
      data,
    } satisfies ClientCacheEntry<T>),
  );
}

export function clientCacheFresh(entry: ClientCacheEntry, maxAgeMs = 30_000): boolean {
  return Date.now() - new Date(entry.savedAt).getTime() <= maxAgeMs;
}

/** A successful mutation invalidates every tab payload; the next read refetches. */
export async function purgeAllClientCache(): Promise<void> {
  await withStore<undefined>(CLIENT_CACHE_STORE, "readwrite", (store) => store.clear());
}

/** Delete every cached tab payload for one account, leaving its outbox untouched. */
export async function purgeClientCache(userId: string, universityId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const transaction = db.transaction(CLIENT_CACHE_STORE, "readwrite");
    const request = transaction.objectStore(CLIENT_CACHE_STORE).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const row = cursor.value as ClientCacheEntry;
      if (row.userId === userId && row.universityId === universityId) cursor.delete();
      cursor.continue();
    };
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      resolve();
    };
  });
}

/** Purge when memberships, blocks, mutes or roles changed since the last visit. */
export async function syncViewerScope(userId: string, universityId: string, scopeVersion: string): Promise<void> {
  try {
    const key = `konnekt_scope_${userId}`;
    const previous = localStorage.getItem(key);
    if (previous && previous !== scopeVersion) await purgeClientCache(userId, universityId);
    localStorage.setItem(key, scopeVersion);
  } catch {
    // Private mode may refuse storage; the cache key still changes.
  }
}

export async function cacheFeed(userId: string, filter: string, posts: PostView[]): Promise<void> {
  await withStore<IDBValidKey>(FEED_STORE, "readwrite", (store) =>
    store.put({ userId, filter, savedAt: new Date().toISOString(), posts } satisfies CachedFeed),
  );
}

export async function readCachedFeed(userId: string): Promise<CachedFeed | null> {
  const value = await withStore<CachedFeed | undefined>(FEED_STORE, "readonly", (store) => store.get(userId));
  return value ?? null;
}

export async function readLatestCachedFeed(): Promise<CachedFeed | null> {
  const rows = await withStore<CachedFeed[]>(FEED_STORE, "readonly", (store) => store.getAll());
  return (rows ?? []).sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0] ?? null;
}

function draftKey(userId: string, clientDraftId: string): string {
  return `${userId}:${clientDraftId}`;
}

export async function saveLocalDraft(draft: LocalDraft): Promise<void> {
  await withStore<IDBValidKey>(DRAFT_STORE, "readwrite", (store) =>
    store.put({ ...draft, key: draftKey(draft.userId, draft.clientDraftId) }),
  );
}

export async function listLocalDrafts(userId: string): Promise<LocalDraft[]> {
  const rows = await withStore<LocalDraft[]>(DRAFT_STORE, "readonly", (store) => store.getAll());
  return (rows ?? [])
    .filter((draft) => draft.userId === userId)
    .sort((a, b) => b.clientUpdatedAt.localeCompare(a.clientUpdatedAt));
}

export async function readLocalDraft(userId: string, contextKey: string): Promise<LocalDraft | null> {
  const drafts = await listLocalDrafts(userId);
  return drafts.find((draft) => draft.contextKey === contextKey) ?? null;
}

export async function readLocalDraftById(userId: string, clientDraftId: string): Promise<LocalDraft | null> {
  const rows = await withStore<LocalDraft[]>(DRAFT_STORE, "readonly", (store) => store.getAll());
  return (rows ?? []).find((draft) => draft.userId === userId && draft.clientDraftId === clientDraftId) ?? null;
}

export async function deleteLocalDraft(userId: string, clientDraftId: string): Promise<void> {
  await withStore<undefined>(DRAFT_STORE, "readwrite", (store) => store.delete(draftKey(userId, clientDraftId)));
}

export async function enqueueOutbox(item: OutboxItem): Promise<void> {
  await withStore<IDBValidKey>(OUTBOX_STORE, "readwrite", (store) => store.put(item));
}

export async function listOutbox(userId: string): Promise<OutboxItem[]> {
  const rows = await withStore<OutboxItem[]>(OUTBOX_STORE, "readonly", (store) => store.getAll());
  return (rows ?? []).filter((item) => item.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeOutbox(id: string): Promise<void> {
  await withStore<undefined>(OUTBOX_STORE, "readwrite", (store) => store.delete(id));
}

export async function updateOutbox(item: OutboxItem): Promise<void> {
  await withStore<IDBValidKey>(OUTBOX_STORE, "readwrite", (store) => store.put(item));
}

export async function enqueueMessageOutbox(item: MessageOutboxItem): Promise<void> {
  await withStore<IDBValidKey>(MESSAGE_OUTBOX_STORE, "readwrite", (store) => store.put(item));
}

export async function listMessageOutbox(userId: string, conversationId?: string): Promise<MessageOutboxItem[]> {
  const rows = await withStore<MessageOutboxItem[]>(MESSAGE_OUTBOX_STORE, "readonly", (store) => store.getAll());
  return (rows ?? [])
    .filter((item) => item.userId === userId && (!conversationId || item.conversationId === conversationId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateMessageOutbox(item: MessageOutboxItem): Promise<void> {
  await withStore<IDBValidKey>(MESSAGE_OUTBOX_STORE, "readwrite", (store) => store.put(item));
}

export async function removeMessageOutbox(id: string): Promise<void> {
  await withStore<undefined>(MESSAGE_OUTBOX_STORE, "readwrite", (store) => store.delete(id));
}

export async function enqueueCheckIn(item: QueuedCheckIn): Promise<void> {
  await withStore<IDBValidKey>(CHECKIN_STORE, "readwrite", (store) => store.put(item));
}

export async function listQueuedCheckIns(eventId: string): Promise<QueuedCheckIn[]> {
  const rows = await withStore<QueuedCheckIn[]>(CHECKIN_STORE, "readonly", (store) => store.getAll());
  return (rows ?? [])
    .filter((item) => item.eventId === eventId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateQueuedCheckIn(item: QueuedCheckIn): Promise<void> {
  await withStore<IDBValidKey>(CHECKIN_STORE, "readwrite", (store) => store.put(item));
}

export async function removeQueuedCheckIn(id: string): Promise<void> {
  await withStore<undefined>(CHECKIN_STORE, "readwrite", (store) => store.delete(id));
}

/**
 * Wipes every trace of the signed-in account from this device: Cache Storage,
 * the offline database (feeds and outbox), and account-scoped localStorage.
 * The service worker is told to drop caches too, in case it holds a precache
 * entry not visible to this document.
 */
/**
 * Sends queued messages in order. 4xx marks the item failed (the content is
 * still shown so the person can copy or discard it); network/5xx stops the
 * loop and leaves it pending for the next foreground sync.
 */
export async function flushMessageOutbox(userId: string): Promise<{ sent: number; failed: number }> {
  const items = await listMessageOutbox(userId);
  let sent = 0;
  let failed = 0;
  for (const item of items) {
    if (!navigator.onLine) break;
    try {
      const response = await fetch(`/api/conversations/${encodeURIComponent(item.conversationId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-konnekt-csrf": csrfToken() },
        body: JSON.stringify({ ...item.payload, clientMessageId: item.id }),
      });
      if (response.ok) {
        await removeMessageOutbox(item.id);
        sent += 1;
        continue;
      }
      if (response.status >= 500) break;
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      await updateMessageOutbox({
        ...item,
        status: "failed",
        attempts: item.attempts + 1,
        error: data.error ?? "Couldn't send this message.",
      });
      failed += 1;
    } catch {
      await updateMessageOutbox({ ...item, attempts: item.attempts + 1 });
      break;
    }
  }
  return { sent, failed };
}

export async function clearKonnektClientData(): Promise<void> {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "KONNEKT_CLEAR_CACHES" });
  } catch {
    // Worker may not be controlling the page yet.
  }
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // Cache Storage can be unavailable in private modes.
  }
  try {
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    });
  } catch {
    // Nothing else to clear.
  }
  try {
    for (const storage of [localStorage, sessionStorage]) {
      const keys = Object.keys(storage).filter((key) => key.startsWith("konnekt"));
      for (const key of keys) storage.removeItem(key);
    }
  } catch {
    // Storage may be blocked.
  }
}

/** Retry queued posts once per item; successful ones are removed. */
export async function flushOutbox(userId: string): Promise<{
  sent: number;
  failed: number;
  sentIds: string[];
  failedItems: Array<{ id: string; error: string }>;
}> {
  const items = await listOutbox(userId);
  let sent = 0;
  let failed = 0;
  const sentIds: string[] = [];
  const failedItems: Array<{ id: string; error: string }> = [];
  for (const item of items) {
    if (!navigator.onLine) break;
    try {
      const response = await fetch("/api/posts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": item.id,
          "x-konnekt-csrf":
            document.cookie.match(/(?:^|;\s*)konnekt_csrf=([^;]+)/)?.[1]?.replace(/^/, "") ?? "",
        },
        body: JSON.stringify(item.payload),
      });
      if (response.ok) {
        // Clean the draft before dropping the outbox row: if the tab dies midway,
        // the retry replays the same idempotency key and finishes cleanup.
        const draftId = item.payload._draftClientDraftId;
        if (typeof draftId === "string") {
          await deleteLocalDraft(item.userId, draftId).catch(() => undefined);
          await fetch(`/api/drafts/${encodeURIComponent(draftId)}`, {
            method: "DELETE",
            headers: { "x-konnekt-csrf": csrfToken() },
            keepalive: true,
          }).catch(() => undefined);
        }
        await removeOutbox(item.id);
        sent += 1;
        sentIds.push(item.id);
        continue;
      }
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      const error = response.status >= 500
        ? "The server didn't respond. Tap Retry — your post won't be duplicated."
        : (data.error ?? "Couldn't send this post.");
      await updateOutbox({
        ...item,
        status: "failed",
        attempts: item.attempts + 1,
        error,
      });
      failed += 1;
      failedItems.push({ id: item.id, error });
      if (response.status >= 500) break;
    } catch {
      const error = "You're offline or the connection dropped. Tap Retry when you're back online.";
      await updateOutbox({ ...item, status: "failed", attempts: item.attempts + 1, error });
      failed += 1;
      failedItems.push({ id: item.id, error });
      break;
    }
  }
  return { sent, failed, sentIds, failedItems };
}
