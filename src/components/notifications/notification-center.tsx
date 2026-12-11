"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  AtSign,
  Bell,
  CalendarClock,
  Layers,
  Megaphone,
  MessageCircle,
  ShieldAlert,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { CenterItem } from "@/lib/notifications/center";
import { cn } from "@/lib/utils";
import { ClayAvatar } from "@/components/ui/clay-avatar";
import { EmptyState } from "@/components/ui/feedback";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { dismissAction, markAllReadAction, markReadAction, muteCategoryAction } from "@/app/(shell)/notifications/actions";

const KIND_ICON: Record<string, typeof Bell> = {
  MENTION: AtSign,
  REPLY: MessageCircle,
  FOLLOW: UserPlus,
  MESSAGE: MessageCircle,
  MESSAGE_REQUEST: MessageCircle,
  EVENT_REMINDER_HOUR: CalendarClock,
  EVENT_REMINDER_START: CalendarClock,
  EVENT_UPDATE: CalendarClock,
  EVENT_CANCELLED: CalendarClock,
  EVENT_WAITLIST_PROMOTED: CalendarClock,
  COMMUNITY_JOIN_APPROVED: Users,
  COMMUNITY_JOIN_DECLINED: Users,
  COMMUNITY_INVITE: Users,
  COMMUNITY_ROLE: Users,
  COMMUNITY_REMOVED: Users,
  ANNOUNCEMENT: Megaphone,
  MODERATION_WARNING: ShieldAlert,
  MODERATION_CONTENT_REMOVED: ShieldAlert,
  MODERATION_SUSPENSION: ShieldAlert,
  MODERATION_REINSTATED: ShieldAlert,
  VERIFICATION_DECISION: ShieldAlert,
  AUDIENCE_POSTS: Layers,
};

function groupFor(date: Date, now: Date): "Today" | "This week" | "Earlier" {
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= startToday) return "Today";
  if (date.getTime() >= startToday - 6 * 24 * 60 * 60 * 1000) return "This week";
  return "Earlier";
}

function timeLabel(date: Date, now: Date): string {
  const diff = now.getTime() - date.getTime();
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 24 * 60 * 60 * 1000 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function Row({
  item,
  now,
  onRead,
  onDismiss,
  onMute,
  busy,
}: {
  item: CenterItem;
  now: Date;
  onRead: (id: string) => void;
  onDismiss: (id: string) => void;
  onMute: (id: string) => void;
  busy: boolean;
}) {
  const Icon = KIND_ICON[item.kind] ?? Bell;
  const date = new Date(item.createdAt);
  return (
    <li className={cn("flex gap-3 px-4 py-3.5 transition-colors", !item.read && "bg-accent-soft/40")}>
      <div className="relative size-10 shrink-0 overflow-hidden rounded-full bg-surface-2">
        {item.actor?.photoUrl ? (
          <Image src={item.actor.photoUrl} alt="" width={40} height={40} className="size-full object-cover" />
        ) : item.actor ? (
          <ClayAvatar seed={item.actor.id} className="size-full" />
        ) : (
          <span className="flex size-full items-center justify-center text-accent-ink">
            <Icon aria-hidden="true" className="size-5" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <Link
          href={item.openable ? `/notifications/open/${item.id}` : item.href}
          onClick={() => {
            if (!item.read) onRead(item.id);
          }}
          className="block rounded-button focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <p className="text-[0.9375rem] leading-snug text-fg">
            {item.actor ? <strong className="font-semibold">{item.actor.fullName}</strong> : null}
            {item.actor && (item.kind === "MESSAGE" || item.kind === "MESSAGE_REQUEST") ? (
              <span className="text-fg-muted"> @{item.actor.username}</span>
            ) : null}
            {item.actor ? " " : null}
            {item.title}
          </p>
          <p className="mt-0.5 flex items-center gap-2 text-tiny text-fg-subtle">
            <span>{timeLabel(date, now)}</span>
            <span aria-hidden="true">·</span>
            <span>{item.categoryLabel}</span>
            {!item.read ? (
              <>
                <span className="sr-only">Unread</span>
                <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
              </>
            ) : null}
          </p>
        </Link>
      </div>
      <div className="flex shrink-0 items-start gap-0.5">
        <IconButton
          label={`Turn off ${item.categoryLabel} notifications`}
          disabled={busy || item.category === "MODERATION_ACCOUNT"}
          onClick={() => onMute(item.id)}
          className="text-fg-subtle"
        >
          <Bell aria-hidden="true" className="size-4" />
        </IconButton>
        <IconButton
          label="Dismiss this notification"
          disabled={busy}
          onClick={() => onDismiss(item.id)}
          className="text-fg-subtle"
        >
          <X aria-hidden="true" className="size-4" />
        </IconButton>
      </div>
    </li>
  );
}

export function NotificationCenter({ items, unread }: { items: CenterItem[]; unread: number }) {
  const [tab, setTab] = useState<"all" | "mentions">("all");
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const now = useMemo(() => new Date(), []);

  const filtered = useMemo(
    () => (tab === "mentions" ? items.filter((item) => item.category === "REPLIES_MENTIONS") : items),
    [items, tab],
  );
  const groups = useMemo(() => {
    const buckets = new Map<string, CenterItem[]>();
    for (const item of filtered) {
      const group = groupFor(new Date(item.createdAt), now);
      buckets.set(group, [...(buckets.get(group) ?? []), item]);
    }
    return ["Today", "This week", "Earlier"]
      .map((label) => ({ label, rows: buckets.get(label) ?? [] }))
      .filter((group) => group.rows.length > 0);
  }, [filtered, now]);

  const run = (task: () => Promise<{ message?: string; error?: string; ok?: boolean }>) => {
    startTransition(async () => {
      const result = await task();
      if (result.error) setMessage(result.error);
      else if (result.message) setMessage(result.message);
    });
  };

  return (
    <div>
      <header className="px-4 pb-3 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-h1 text-fg">Notifications</h1>
            <p className="mt-1 text-small text-fg-muted">Replies, people, events and campus notices in one place.</p>
          </div>
          <ButtonLink href="/settings/notifications" variant="ghost" size="sm" className="shrink-0">
            Settings
          </ButtonLink>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div role="tablist" aria-label="Notification tabs" className="flex gap-1 rounded-chip bg-surface-2 p-1">
            {(["all", "mentions"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={cn(
                  "min-h-11 rounded-chip px-4 text-small font-semibold transition-colors",
                  tab === value ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg",
                )}
              >
                {value === "all" ? "All" : "Mentions"}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending || unread === 0}
            loading={pending}
            onClick={() => run(markAllReadAction)}
          >
            Mark all read
          </Button>
        </div>
        {message ? (
          <p role="status" className="mt-2 text-small text-fg-muted">
            {message}
          </p>
        ) : null}
      </header>

      <div className="overflow-hidden rounded-card border border-border bg-surface">
        {groups.length === 0 ? (
          <EmptyState
            illustration="notifications"
            title={tab === "mentions" ? "No mentions yet" : "You're all caught up"}
            description={
              tab === "mentions"
                ? "When someone mentions you in a post or comment, it lands here."
                : "Replies, new followers, event reminders and campus notices will show up here."
            }
            action={
              <ButtonLink href="/settings/notifications" variant="secondary" size="sm">
                Choose what you get
              </ButtonLink>
            }
          />
        ) : (
          groups.map((group) => (
            <section key={group.label} aria-labelledby={`group-${group.label.replace(" ", "-")}`}>
              <h2
                id={`group-${group.label.replace(" ", "-")}`}
                className="border-b border-border bg-surface-2/60 px-4 py-2 text-tiny font-semibold uppercase tracking-wide text-fg-subtle"
              >
                {group.label}
              </h2>
              <ul className="divide-y divide-border">
                {group.rows.map((item) => (
                  <Row
                    key={item.id}
                    item={item}
                    now={now}
                    busy={pending}
                    onRead={(id) => void markReadAction([id])}
                    onDismiss={(id) => run(() => dismissAction(id))}
                    onMute={(id) => run(() => muteCategoryAction(id))}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
