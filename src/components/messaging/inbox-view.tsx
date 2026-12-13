"use client";

import Link from "next/link";
import { useState } from "react";
import { BellOff, Pin, Users } from "lucide-react";
import { Avatar } from "@/components/ui/display";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { SegmentedControl } from "@/components/ui/navigation";
import { apiPost } from "@/lib/posts/client";
import type { ConversationSummary } from "@/lib/messaging/client-types";
import { useMessaging } from "./messaging-provider";
import { StartConversationButton } from "./start-conversation";

function rowAvatar(row: ConversationSummary, userId: string) {
  if (row.type === "GROUP") return { name: row.name, seed: row.id, src: row.photoUrl };
  const other = row.members.find((member) => member.userId !== userId) ?? row.members[0] ?? null;
  return { name: row.name, seed: other?.username ?? row.id, src: other?.photoUrl ?? null };
}

function when(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const days = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  if (days < 7) return date.toLocaleDateString([], { weekday: "short" });
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

// Exported because the chat's desktop rail shows the same list: one row, one
// accessible name, one set of unread/pinned glyphs, so a conversation cannot be
// described differently in the two places it appears.
export function ConversationRow({ row, userId, active = false }: { row: ConversationSummary; userId: string; active?: boolean }) {
  const avatar = rowAvatar(row, userId);
  const other = row.type === "DM" ? row.members.find((member) => member.userId !== userId) ?? null : null;
  const muted = row.viewer.mutedUntil && new Date(row.viewer.mutedUntil) > new Date();
  return (
    <Link
      href={`/inbox/${row.id}`}
      aria-current={active ? "true" : undefined}
      className={`flex min-h-[72px] items-center gap-3 border-b border-border px-3.5 py-3 transition-colors last:border-0 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${active ? "bg-surface-2" : ""}`}
    >
      <span className="relative">
        <Avatar name={avatar.name} seed={avatar.seed} src={avatar.src} size="md" />
        {row.type === "GROUP" ? (
          <span className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-surface text-fg-muted ring-2 ring-surface">
            <Users aria-hidden="true" className="size-2.5" />
          </span>
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-body font-semibold text-fg">{row.name}</span>
          <span className="shrink-0 text-tiny text-fg-subtle">{when(row.lastMessageAt)}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5">
          {other ? (
            <span className="shrink-0 text-tiny text-fg-subtle">@{other.username}</span>
          ) : null}
          <span className={`truncate text-small ${row.unread > 0 ? "font-medium text-fg" : "text-fg-muted"}`}>
            {row.snippetKind === "IMAGE" ? "Photo" : row.snippet || "No messages yet"}
          </span>
          {row.viewer.pinnedAt ? <Pin aria-hidden="true" className="size-3 shrink-0 text-fg-subtle" /> : null}
          {muted ? <BellOff aria-hidden="true" className="size-3 shrink-0 text-fg-subtle" /> : null}
          {row.unread > 0 ? (
            <span className="ml-auto shrink-0 rounded-full bg-accent px-1.5 text-tiny font-bold leading-5 text-accent-fg">
              {row.unread > 99 ? "99+" : row.unread}
            </span>
          ) : null}
        </span>
      </span>
    </Link>
  );
}

function RequestRow({ row, userId }: { row: ConversationSummary; userId: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { refresh } = useMessaging();
  const avatar = rowAvatar(row, userId);
  const other = row.type === "DM" ? row.members.find((member) => member.userId !== userId) ?? null : null;

  const act = async (action: "accept" | "decline" | "block") => {
    setBusy(action);
    setError(null);
    try {
      await apiPost(`/api/conversations/${row.id}/requests`, {
        action,
        invite: row.type === "GROUP" && row.viewer.state === "INVITED",
      });
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't do that.");
      setBusy(null);
    }
  };

  return (
    <div className="border-b border-border px-3.5 py-4 last:border-0">
      <div className="flex items-start gap-3">
        <Avatar name={avatar.name} seed={avatar.seed} src={avatar.src} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-semibold text-fg">{row.name}</p>
          <p className="truncate text-tiny text-fg-muted">
            {other ? `@${other.username} · ` : ""}
            {row.type === "GROUP" ? "Group invite" : "Wants to message you"} · {when(row.lastMessageAt)}
          </p>
          <p className="mt-1 line-clamp-2 text-small text-fg-muted">{row.snippet || "No message yet"}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" loading={busy === "accept"} onClick={() => void act("accept")}>
              {row.type === "GROUP" ? "Join group" : "Accept"}
            </Button>
            <Button size="sm" variant="secondary" loading={busy === "decline"} onClick={() => void act("decline")}>
              Decline
            </Button>
            <Button size="sm" variant="ghost" loading={busy === "block"} onClick={() => void act("block")}>
              Block
            </Button>
          </div>
          {error ? <p className="mt-2 text-small text-danger">{error}</p> : null}
        </div>
      </div>
    </div>
  );
}

/* The desktop detail pane. Everything in it is already in the provider's
   `chats` payload — the newest conversation and its unread count — so the second
   column is a different *view* of data the page holds, not a second copy of the
   list and not a fetch the phone does not need. No truncation anywhere in it: a
   clipped text with nothing exposing it is a defect the audit reports and
   screenshots prove (it reported exactly that on a member row and on every
   person row), so the copy wraps and the card grows instead. */
function InboxPreview({ row, userId }: { row: ConversationSummary; userId: string }) {
  const avatar = rowAvatar(row, userId);
  return (
    <aside className="inbox-preview-pane" aria-label="Most recent conversation">
      <div className="rounded-card border border-border bg-surface p-4">
        <div className="flex items-center gap-3">
          <Avatar name={avatar.name} seed={avatar.seed} src={avatar.src} size="md" />
          <div className="min-w-0">
            <p className="break-words text-body font-semibold text-fg">{avatar.name}</p>
            <p className="mt-0.5 text-tiny text-fg-subtle">{when(row.lastMessageAt)}</p>
          </div>
        </div>
        <p className="mt-3 break-words text-small text-fg-muted">{row.snippet || "No messages yet"}</p>
        <Link
          href={`/inbox/${row.id}`}
          className="mt-4 inline-flex min-h-11 items-center rounded-button px-1 text-small font-semibold text-accent-ink hover:underline"
        >
          Open conversation
        </Link>
      </div>
      <p className="mt-3 px-1 text-tiny text-fg-subtle">
        {row.unread > 0 ? `${row.unread} unread in this conversation.` : "Nothing unread in this conversation."}
      </p>
    </aside>
  );
}

export function InboxView() {
  const { userId, chats, requests, unread, mode, syncRetryAfter } = useMessaging();
  const [box, setBox] = useState<"chats" | "requests">("chats");
  const list = box === "chats" ? chats : requests;
  const preview = box === "chats" ? chats[0] ?? null : null;

  return (
    <div className="inbox-page px-1 pb-6 pt-2">
      <header className="px-3 pb-3 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-h1 text-fg">Inbox</h1>
            <p className="mt-1 text-small text-fg-muted">
              {unread > 0 ? `${unread} unread message${unread === 1 ? "" : "s"}` : "Direct messages and groups at your university."}
            </p>
          </div>
          <StartConversationButton compact />
        </div>
        <div className="mt-4">
          <SegmentedControl
            label="Inbox"
            value={box}
            onChange={setBox}
            options={[
              { value: "chats", label: "Chats" },
              {
                value: "requests",
                label: requests.length > 0 ? `Requests (${requests.length})` : "Requests",
              },
            ]}
          />
        </div>
        {mode === "polling" ? (
          <p className="mt-2 text-tiny text-fg-subtle">Live updates are on polling; messages still arrive within 30 seconds.</p>
        ) : null}
        {syncRetryAfter !== null ? (
          <p role="status" aria-live="polite" className="mt-2 text-tiny text-fg-muted">
            Inbox updates are pausing after a burst. Try again in {syncRetryAfter} second
            {syncRetryAfter === 1 ? "" : "s"}; the messages already loaded stay here.
          </p>
        ) : null}
      </header>

      {/* `inbox-lane` measures the lane, `inbox-panes` splits it. When there is
          nothing to preview (the Requests tab, or an empty inbox) the grid keeps
          one centred column instead of leaving an empty pane beside the list. */}
      <div className="inbox-lane">
      <div className={preview ? "inbox-panes" : "inbox-panes inbox-panes--single"}>
      <div className="inbox-pane-list min-w-0 rounded-card border border-border bg-surface">
        {list.length === 0 ? (
          box === "chats" ? (
            <EmptyState
              illustration="inbox"
              compact
              title="Your inbox is quiet"
              description="Start a conversation with a classmate, or accept a message request when one arrives."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <ButtonLink href="/people" variant="secondary" leftIcon={<Users aria-hidden="true" className="size-4" />}>
                    Find people
                  </ButtonLink>
                  <StartConversationButton />
                </div>
              }
            />
          ) : (
            <EmptyState
              illustration="inbox"
              compact
              title="No message requests"
              description="Requests are first messages from people you don't follow. They wait here until you accept, decline or block them."
              action={
                <ButtonLink href="/people" variant="secondary" leftIcon={<Users aria-hidden="true" className="size-4" />}>
                  Find people
                </ButtonLink>
              }
            />
          )
        ) : box === "chats" ? (
          list.map((row) => <ConversationRow key={row.id} row={row} userId={userId} />)
        ) : (
          list.map((row) => <RequestRow key={row.id} row={row} userId={userId} />)
        )}
      </div>
        {preview ? <InboxPreview row={preview} userId={userId} /> : null}
      </div>
      </div>
    </div>
  );
}
