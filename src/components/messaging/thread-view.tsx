"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ImagePlus, Info, Search, Send, X } from "lucide-react";
import { Avatar } from "@/components/ui/display";
import { Button, IconButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-controls";
import { Dialog } from "@/components/ui/overlays";
import { apiPatch, apiPost, csrfToken } from "@/lib/posts/client";
import {
  enqueueMessageOutbox,
  flushMessageOutbox,
  listMessageOutbox,
  readClientCache,
  writeClientCache,
  type MessageOutboxItem,
} from "@/lib/offline/store";
import type { ConversationPage, MessageView } from "@/lib/messaging/client-types";
import { latestSequence, mergeMessagesBySequence, sequenceGapDetected } from "@/lib/messaging/sync";
import { useMessaging } from "./messaging-provider";
import { InboxRail } from "./inbox-rail";
import { MessageBubble } from "./message-bubble";
import { MentionTextArea } from "@/components/pulse/mention-textarea";

interface Me {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
}

function outboxToMessage(item: MessageOutboxItem, me: Me): MessageView {
  return {
    id: `outbox:${item.id}`,
    conversationId: item.conversationId,
    seq: Number.MAX_SAFE_INTEGER - 1,
    sender: { id: me.id, username: me.username, fullName: me.fullName, photoUrl: me.photoUrl },
    kind: item.payload.kind,
    body: item.payload.body,
    mediaUrl: null,
    replyTo: null,
    clientMessageId: item.id,
    createdAt: item.createdAt,
    editedAt: null,
    deletedForAll: false,
    reactions: [],
  };
}

export function ThreadView({
  conversationId,
  initialPage,
  me,
  universityId,
}: {
  conversationId: string;
  initialPage: ConversationPage;
  me: Me;
  universityId: string;
}) {
  const { userId, pointer, refresh } = useMessaging();
  const [header, setHeader] = useState(initialPage.header);
  const [messages, setMessages] = useState(initialPage.messages);
  const [nextCursor, setNextCursor] = useState(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState(initialPage.hasMore);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [outbox, setOutbox] = useState<MessageOutboxItem[]>([]);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [editing, setEditing] = useState<MessageView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MessageView[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const bottom = useRef<HTMLDivElement | null>(null);
  const composer = useRef<HTMLTextAreaElement | null>(null);
  const firstLoad = useRef(true);
  const lastSeq = useRef(initialPage.header.lastSeq);
  const syncQueue = useRef<Promise<void>>(Promise.resolve());
  const cooldownTimer = useRef<number | null>(null);
  const largeGroup = header.type === "GROUP" && header.members.length > 10;

  const loadOutbox = useCallback(async () => {
    setOutbox(await listMessageOutbox(userId, conversationId).catch(() => []));
  }, [conversationId, userId]);

  const markReadUpTo = useCallback(
    (target: ConversationPage["header"]) => {
      if (target.lastSeq <= target.viewer.lastReadSeq) return;
      void fetch(`/api/conversations/${conversationId}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-konnekt-csrf": csrfToken() },
        body: JSON.stringify({ seq: target.lastSeq }),
        keepalive: true,
      }).then(() => refresh()).catch(() => undefined);
    },
    [conversationId, refresh],
  );

  const performSync = useCallback(
    async (options: { full?: boolean } = {}) => {
      try {
        if (options.full) {
          // Edits, reactions and deletes keep their seq, so they cannot appear
          // in an afterSeq window; a full page is the only way to see them.
          const response = await fetch(`/api/conversations/${conversationId}`, {
            headers: { Accept: "application/json" },
          });
          if (!response.ok) return;
          const page = (await response.json()) as ConversationPage;
          setHeader(page.header);
          setMessages((current) => mergeMessagesBySequence(current, page.messages));
          setNextCursor((current) => current ?? page.nextCursor);
          setHasMore((current) => current || page.hasMore);
          lastSeq.current = Math.max(lastSeq.current, page.header.lastSeq);
          markReadUpTo(page.header);
          return;
        }

        // Resume from the last seq we actually stored. Every response fills the
        // range after it, so a dropped pointer or a closed socket leaves no hole.
        let from = lastSeq.current;
        let latestHeader: ConversationPage["header"] | null = null;
        for (let index = 0; index < 20; index += 1) {
          const response = await fetch(`/api/conversations/${conversationId}?afterSeq=${from}`, {
            headers: { Accept: "application/json" },
          });
          if (!response.ok) return;
          const page = (await response.json()) as ConversationPage;
          latestHeader = page.header;
          setHeader(page.header);
          setMessages((current) => mergeMessagesBySequence(current, page.messages));
          const newest = latestSequence(page.messages, from);
          from = Math.max(from, newest);
          lastSeq.current = from;
          if (from >= page.header.lastSeq || page.messages.length < 30) break;
        }
        if (latestHeader) markReadUpTo(latestHeader);
      } catch {
        const cached = await readClientCache<ConversationPage>(userId, universityId, "conversation", conversationId, "v1");
        if (cached) {
          setHeader(cached.data.header);
          setMessages((current) => (current.length ? current : cached.data.messages));
          lastSeq.current = Math.max(lastSeq.current, cached.data.header.lastSeq);
        }
      }
    },
    [conversationId, markReadUpTo, universityId, userId],
  );

  // Serialize syncs. A poll that started before an edit must finish before the
  // edit's full refresh, never after it with an older body.
  const loadLatest = useCallback(
    (options: { full?: boolean } = {}) => {
      const next = syncQueue.current.then(() => performSync(options));
      syncQueue.current = next.catch(() => undefined);
      return next;
    },
    [performSync],
  );

  useEffect(() => {
    void writeClientCache<ConversationPage>(
      userId,
      universityId,
      "conversation",
      conversationId,
      { header, messages, nextCursor, hasMore },
      "v1",
    );
  }, [conversationId, hasMore, header, messages, nextCursor, universityId, userId]);

  // A pointer is only a hint. If it is ahead by more than one, the afterSeq
  // fetch fills every missing seq from our stored cursor.
  useEffect(() => {
    if (!pointer || pointer.conversationId !== conversationId) return;
    if (pointer.seq <= lastSeq.current) return;
    const gap = sequenceGapDetected(pointer.seq, lastSeq.current);
    if (gap || pointer.seq > lastSeq.current) void loadLatest();
  }, [conversationId, loadLatest, pointer]);

  useEffect(() => {
    void loadOutbox();
    void loadLatest();
    const onChange = () => void loadOutbox();
    window.addEventListener("konnekt:outbox-changed", onChange);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void loadLatest();
        void loadOutbox();
      }
    }, 5_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadLatest();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("konnekt:outbox-changed", onChange);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(interval);
    };
  }, [loadLatest, loadOutbox]);

  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      bottom.current?.scrollIntoView({ block: "end" });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" }), 50);
    return () => window.clearTimeout(timer);
  }, [messages.length]);

  const optimistic = useMemo(() => {
    const serverClientIds = new Set(messages.map((message) => message.clientMessageId));
    return outbox
      .filter((item) => !serverClientIds.has(item.id))
      .map((item) => ({ item, message: outboxToMessage(item, me) }));
  }, [me, messages, outbox]);

  const loadOlder = async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await fetch(`/api/conversations/${conversationId}?cursor=${nextCursor}`, {
        headers: { Accept: "application/json" },
      });
      if (response.ok) {
        const page = (await response.json()) as ConversationPage;
        setMessages((current) => mergeMessagesBySequence(page.messages, current));
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
      }
    } finally {
      setLoadingOlder(false);
    }
  };

  const startCooldown = useCallback(() => {
    if (!largeGroup) return;
    setCooldown(true);
    if (cooldownTimer.current) window.clearTimeout(cooldownTimer.current);
    cooldownTimer.current = window.setTimeout(() => setCooldown(false), 2_000);
  }, [largeGroup]);

  useEffect(() => {
    return () => {
      if (cooldownTimer.current) window.clearTimeout(cooldownTimer.current);
    };
  }, []);

  const queue = async (input: MessageOutboxItem["payload"]) => {
    startCooldown();
    const id = crypto.randomUUID();
    const item: MessageOutboxItem = {
      id,
      userId,
      conversationId,
      createdAt: new Date().toISOString(),
      attempts: 0,
      status: "pending",
      payload: input,
    };
    await enqueueMessageOutbox(item);
    await loadOutbox();
    setText("");
    setReplyTo(null);
    if (navigator.onLine) {
      await flushMessageOutbox(userId).catch(() => undefined);
      window.dispatchEvent(new CustomEvent("konnekt:outbox-changed"));
      window.dispatchEvent(new CustomEvent("konnekt:message-sent", { detail: { conversationId } }));
      await loadOutbox();
      await loadLatest();
      await refresh();
    }
  };

  const send = async () => {
    if (!text.trim() || busy || cooldown) return;
    setError(null);
    if (editing) {
      setBusy(true);
      try {
        await apiPatch(`/api/messages/${editing.id}`, { body: text.trim() });
        setEditing(null);
        setText("");
        await loadLatest({ full: true });
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Couldn't edit that message.");
      } finally {
        setBusy(false);
      }
      return;
    }
    await queue({
      body: text.trim(),
      kind: "TEXT",
      mediaPublicId: null,
      replyToMessageId: replyTo?.id ?? null,
    });
  };

  const attach = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/messages/upload", {
        method: "POST",
        headers: { "x-konnekt-csrf": csrfToken() },
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as { publicId?: string; error?: string };
      if (!response.ok || !data.publicId) throw new Error(data.error ?? "Couldn't upload that image.");
      await queue({ body: null, kind: "IMAGE", mediaPublicId: data.publicId, replyToMessageId: replyTo?.id ?? null });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't upload that image.");
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    setAccepting(true);
    try {
      await apiPost(`/api/conversations/${conversationId}/requests`, {
        action: "accept",
        invite: header.type === "GROUP" && header.viewer.state === "INVITED",
      });
      await loadLatest();
      await refresh();
    } finally {
      setAccepting(false);
    }
  };

  const search = async () => {
    if (query.trim().length < 2) return;
    setSearching(true);
    try {
      const response = await fetch(`/api/conversations/${conversationId}/search?q=${encodeURIComponent(query.trim())}`, {
        headers: { Accept: "application/json" },
      });
      const data = (await response.json().catch(() => ({}))) as { messages?: MessageView[] };
      setResults(data.messages ?? []);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const jump = (message: MessageView) => {
    setSearchOpen(false);
    const node = document.getElementById(`message-${message.id}`);
    if (node) {
      node.scrollIntoView({ block: "center", behavior: "smooth" });
      node.classList.add("ring-2", "ring-accent");
      window.setTimeout(() => node.classList.remove("ring-2", "ring-accent"), 1600);
    }
  };

  const other = header.type === "DM" ? header.members.find((member) => member.userId !== me.id) ?? null : null;
  const avatar =
    header.type === "GROUP"
      ? { name: header.name, seed: header.id, src: header.photoUrl }
      : {
          name: header.name,
          seed: other?.username ?? header.id,
          src: other?.photoUrl ?? null,
        };

  return (
    <div className="flex min-h-[calc(100dvh-var(--tab-bar-height))] flex-col bg-bg">
      {/* `.thread-lane` is the container the reading measure queries (see
         `src/styles/inbox.css`). It deliberately stops before the composer: the
         composer is `fixed` on phones, and layout containment would make this
         box — which is as tall as the whole conversation — its containing block,
         so the composer would only appear at the end of the thread. */}
      <div className="thread-lane">
      {/* Master-detail at desktop: the conversation rail and the thread are two
          panes of one fixed-height grid, each with its own scroll, and the composer
          is the last row of the thread pane instead of something pinned to the
          bottom of the viewport. Below the container's 42rem the rail is not
          rendered at all and `.thread-panes` / `.thread-main` are transparent
          wrappers, so a phone gets exactly the page it has always had. */}
      <div className="thread-panes">
      <aside className="thread-rail">
        <InboxRail activeConversationId={conversationId} />
      </aside>
      <div className="thread-main">
      <header className="sticky top-0 z-20 flex min-h-14 items-center gap-1 border-b border-border bg-bg/95 px-1 backdrop-blur">
        <Link
          href="/inbox"
          aria-label="Back to inbox"
          className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-surface-2"
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Link>
        <Link href={`/inbox/${conversationId}/info`} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-button py-1 pr-1 hover:bg-surface-2">
          <Avatar name={avatar.name} seed={avatar.seed} src={avatar.src} size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-small font-semibold text-fg">{header.name}</span>
            <span className="block truncate text-tiny text-fg-muted">
              {header.type === "GROUP"
                ? `${header.members.length} members`
                : other
                  ? header.name === "Deleted account"
                    ? "Deleted account"
                    : `@${other.username}`
                  : ""}
            </span>
          </span>
        </Link>
        <IconButton label="Search conversation" onClick={() => setSearchOpen(true)}>
          <Search aria-hidden="true" className="size-5" />
        </IconButton>
        <Link
          href={`/inbox/${conversationId}/info`}
          aria-label="Conversation details"
          className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-surface-2"
        >
          <Info aria-hidden="true" className="size-5" />
        </Link>
      </header>

      {/* `pb-40` reserves the fixed composer's height on a phone; in the pane the
          composer is in flow, so that much padding would just be dead space after
          the last message. */}
      <div className="thread-scroll mx-auto w-full max-w-[760px] flex-1 px-0 pb-40 pt-2 lg:pb-4">
        {hasMore ? (
          <div className="flex justify-center py-2">
            <Button size="sm" variant="ghost" loading={loadingOlder} onClick={() => void loadOlder()}>
              Load earlier messages
            </Button>
          </div>
        ) : null}

        {messages.length === 0 && optimistic.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-body font-semibold text-fg">Say hello</p>
            <p className="mt-1 text-small text-fg-muted">This is the start of your conversation with {header.name}.</p>
          </div>
        ) : null}

        {messages.map((message) => (
          <div key={message.id} id={`message-${message.id}`} className="rounded-lg transition-shadow">
            <MessageBubble
              message={message}
              meId={me.id}
              ownGroup={header.type === "GROUP"}
              canDeleteForAll={header.viewer.role === "OWNER" || header.viewer.role === "ADMIN"}
              onReply={(target) => {
                setReplyTo(target);
                composer.current?.focus();
              }}
              onEdit={(target) => {
                setEditing(target);
                setText(target.body ?? "");
                composer.current?.focus();
              }}
              onChanged={() => void loadLatest({ full: true })}
            />
          </div>
        ))}

        {optimistic.map(({ item, message }) => (
          <div key={message.id} className="flex justify-end px-3 py-1">
            <div className="message-bubble max-w-[86%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-body text-accent-fg">
              {item.payload.kind === "IMAGE" ? <p className="italic">Photo queued</p> : <p className="whitespace-pre-wrap break-words">{item.payload.body}</p>}
              <p className="mt-1 text-right text-tiny text-accent-fg/70">
                {item.status === "failed" ? item.error ?? "Couldn't send" : "Sending…"}
              </p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      {/* `--sticky-bottom` is the tab bar's own height plus the safe area, from
          one token: the composer used to guess 3.5rem against a 4rem bar, so its
          bottom row of pixels sat under the nav and the audit scored the overlap
          that a real thumb would hit. */}
      <div className="thread-composer fixed inset-x-0 bottom-[var(--sticky-bottom)] z-20 border-t border-border bg-bg/95 pb-2 backdrop-blur lg:static lg:w-full lg:border-0 lg:bg-transparent lg:pb-4">
        {header.viewer.state !== "ACTIVE" ? (
          <div className="mx-3 mt-2 flex items-center justify-between gap-3 rounded-card border border-border bg-surface p-3">
            <p className="text-small text-fg-muted">
              {header.viewer.state === "REQUESTED" ? "Accept this request to reply." : "Join this group to send messages."}
            </p>
            <Button size="sm" loading={accepting} onClick={() => void accept()}>
              {header.type === "GROUP" ? "Join" : "Accept"}
            </Button>
          </div>
        ) : (
          <div className="px-3 pt-2 lg:px-0">
            {replyTo || editing ? (
              <div className="mb-1 flex items-center justify-between gap-3 rounded-t-button border border-b-0 border-border bg-surface-2 px-3 py-2">
                <p className="min-w-0 truncate text-tiny text-fg-muted">
                  {editing ? "Editing message" : `Replying to ${replyTo?.sender.fullName}`}
                  {!editing && replyTo?.body ? `: ${replyTo.body.slice(0, 80)}` : ""}
                </p>
                <IconButton
                  label={editing ? "Cancel edit" : "Cancel reply"}
                  onClick={() => {
                    setReplyTo(null);
                    setEditing(null);
                    if (editing) setText("");
                  }}
                >
                  <X aria-hidden="true" className="size-4" />
                </IconButton>
              </div>
            ) : null}
            <div className="flex items-end gap-1.5 rounded-card border border-border bg-surface p-1.5">
              <label
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-fg-muted hover:bg-surface-2"
                aria-label="Attach a photo"
              >
                <ImagePlus aria-hidden="true" className="size-5" />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={busy || cooldown}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void attach(file);
                  }}
                />
              </label>
              <div className="relative flex-1">
                <MentionTextArea
                  textareaRef={composer}
                  value={text}
                  onChange={setText}
                  rows={1}
                  maxLength={4_000}
                  placeholder={editing ? "Edit your message" : "Message"}
                  ariaLabel="Message"
                  onEnter={() => void send()}
                  className="max-h-32 min-h-11 w-full flex-1 resize-none bg-transparent px-2 py-2.5 text-body text-fg placeholder:text-fg-subtle focus:outline-none"
                />
              </div>
              <Button
                size="sm"
                aria-label="Send message"
                disabled={!text.trim() || busy || cooldown}
                loading={busy}
                onClick={() => void send()}
                className="size-11 rounded-full"
              >
                {!busy ? <Send aria-hidden="true" className="size-4" /> : null}
              </Button>
            </div>
            {cooldown ? <p className="mt-1 px-2 text-tiny text-fg-subtle">Large groups: wait a moment between messages.</p> : null}
            {error ? <p className="mt-1 px-2 text-tiny text-danger">{error}</p> : null}
          </div>
        )}
      </div>
      </div>
      </div>
      </div>

      <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} title="Search this conversation" description="Search the most recent 1,000 messages.">
        <div className="flex gap-2">
          <TextField
            label="Search messages"
            hideLabel
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void search();
            }}
            placeholder="Search messages"
            leading={<Search aria-hidden="true" className="size-4" />}
          />
          <Button variant="secondary" onClick={() => void search()} loading={searching}>
            Search
          </Button>
        </div>
        <div className="mt-3 max-h-72 overflow-y-auto">
          {results === null ? null : results.length === 0 ? (
            <p className="py-4 text-small text-fg-muted">No message matches that.</p>
          ) : (
            results.map((message) => (
              <button
                key={message.id}
                type="button"
                onClick={() => jump(message)}
                className="block w-full rounded-button px-2 py-2 text-left hover:bg-surface-2"
              >
                <span className="block text-tiny text-fg-subtle">
                  {message.sender.fullName} · {new Date(message.createdAt).toLocaleDateString()}
                </span>
                <span className="line-clamp-2 text-small text-fg">{message.body}</span>
              </button>
            ))
          )}
        </div>
      </Dialog>
    </div>
  );
}
