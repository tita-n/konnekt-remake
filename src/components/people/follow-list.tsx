import Link from "next/link";
import type { FollowListEntry } from "@/lib/services/follow";
import { Avatar } from "@/components/ui/display";
import { EmptyState } from "@/components/ui/feedback";
import { FollowButton } from "./follow-button";
import { MessageIconButton } from "@/components/messaging/message-button";

export function FollowList({
  entries,
  emptyTitle,
  emptyDescription,
}: {
  entries: FollowListEntry[];
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (entries.length === 0) {
    return (
      <div className="rounded-card border border-border bg-surface">
        <EmptyState illustration="default" title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }
  return (
    <ul className="overflow-hidden rounded-card border border-border bg-surface">
      {entries.map((person) => (
        <li key={person.id} className="flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0">
          <Link
            href={`/profile/${person.username}`}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-button focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="md" />
            <span className="min-w-0">
              <span className="block truncate text-small font-semibold text-fg">{person.fullName}</span>
              <span className="block truncate text-tiny text-fg-muted">@{person.username}</span>
              {person.departmentName || person.level ? (
                <span className="block truncate text-tiny text-fg-subtle">
                  {[person.departmentName, person.level ? `${person.level}L` : null].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </span>
          </Link>
          {person.isMutual ? (
            <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-tiny font-semibold text-accent-soft-fg">
              Follows you
            </span>
          ) : null}
          {!person.isSelf ? (
            <>
              <MessageIconButton username={person.username} fullName={person.fullName} />
              <FollowButton username={person.username} initialFollowing={person.isFollowing} />
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
