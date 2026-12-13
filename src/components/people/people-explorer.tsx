"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Search, UserRound, X } from "lucide-react";
import type { PeopleCard } from "@/lib/services/follow";
import type { DiscoveryChip } from "@/lib/domain/follow";
import { DISCOVERY_CHIP_LABELS, DISCOVERY_CHIPS } from "@/lib/domain/follow";
import { apiGet, apiPost } from "@/lib/posts/client";
import { retryAfterFromError } from "@/lib/read-limit";
import { Avatar, Skeleton } from "@/components/ui/display";
import { EmptyState, ErrorState } from "@/components/ui/feedback";
import { RateLimitedState } from "@/components/ui/rate-limited";
import { useToast } from "@/components/providers/toast-provider";
import { FollowButton } from "./follow-button";
import { MessageIconButton } from "@/components/messaging/message-button";

export function PeopleExplorer({ initial }: { initial: PeopleCard[] }) {
  const [chip, setChip] = useState<DiscoveryChip>("department");
  const [people, setPeople] = useState<PeopleCard[]>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const timer = useRef<number | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  async function loadChip(next: DiscoveryChip) {
    setChip(next);
    setQuery("");
    setLoading(true);
    setError(null);
    setRetryAfter(null);
    try {
      const { data } = await apiGet<{ people: PeopleCard[] }>(`/api/people/discover?chip=${next}`);
      setPeople(data.people);
    } catch (err) {
      const seconds = retryAfterFromError(err);
      if (seconds !== null) setRetryAfter(seconds);
      else setError(err instanceof Error ? err.message : "Couldn't load people.");
    } finally {
      setLoading(false);
    }
  }

  function onQueryChange(value: string) {
    setQuery(value);
    if (timer.current) window.clearTimeout(timer.current);
    if (value.trim().length < 2) {
      if (value.trim().length === 0) void loadChip(chip);
      return;
    }
    timer.current = window.setTimeout(() => {
      setSearching(true);
      setError(null);
      setRetryAfter(null);
      apiGet<{ people: PeopleCard[] }>(`/api/people/search?q=${encodeURIComponent(value.trim())}`)
        .then(({ data }) => setPeople(data.people))
        .catch((err: unknown) => {
          const seconds = retryAfterFromError(err);
          if (seconds !== null) setRetryAfter(seconds);
          else setError(err instanceof Error ? err.message : "Couldn't search right now.");
        })
        .finally(() => setSearching(false));
    }, 300);
  }

  async function dismiss(person: PeopleCard) {
    setPeople((current) => current.filter((row) => row.id !== person.id));
    try {
      await apiPost("/api/people/dismiss", { username: person.username });
      toast({ title: `You won't see ${person.fullName} in suggestions`, variant: "success" });
    } catch (error) {
      setPeople((current) => [person, ...current]);
      toast({
        title: "Couldn't dismiss that suggestion",
        description: error instanceof Error ? error.message : undefined,
        variant: "error",
      });
    }
  }

  const searchingMode = query.trim().length >= 2;

  return (
    <div>
      <label className="relative mx-3.5 mt-2 block">
        <span className="sr-only">Search people by name or username</span>
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search by name or username"
          className="min-h-11 w-full rounded-button border border-border bg-surface pl-9 pr-3 text-small text-fg placeholder:text-fg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
      </label>

      {!searchingMode ? (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto px-3.5 py-2" role="group" aria-label="Discovery filters">
          {DISCOVERY_CHIPS.map((value) => {
            const selected = chip === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => void loadChip(value)}
                aria-pressed={selected}
                className="-my-1.5 inline-flex min-h-11 shrink-0 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <span
                  className={
                    selected
                      ? "inline-flex min-h-8 items-center rounded-full border border-accent bg-accent px-3.5 text-small font-medium text-accent-fg"
                      : "inline-flex min-h-8 items-center rounded-full border border-border bg-surface px-3.5 text-small font-medium text-fg hover:border-border-strong hover:bg-surface-2"
                  }
                >
                  {DISCOVERY_CHIP_LABELS[value]}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mt-1 space-y-2 px-3.5 pb-6">
        {loading || searching ? (
          <PeopleSkeleton />
        ) : retryAfter !== null ? (
          <div className="rounded-card border border-border bg-surface">
            <RateLimitedState
              retryAfter={retryAfter}
              title="People search is pausing"
              onRetry={() => (searchingMode ? onQueryChange(query) : void loadChip(chip))}
            />
          </div>
        ) : error ? (
          <div className="rounded-card border border-border bg-surface">
            <ErrorState description={error} onRetry={() => (searchingMode ? onQueryChange(query) : void loadChip(chip))} />
          </div>
        ) : people.length === 0 ? (
          <div className="rounded-card border border-border bg-surface">
            <EmptyState
              illustration="default"
              title={searchingMode ? "No one found" : "No suggestions yet"}
              description={
                searchingMode
                  ? "Try another name or username. Only verified students at your university appear here."
                  : "We'll suggest classmates as your department, level and communities fill up."
              }
            />
          </div>
        ) : (
          <ul className="overflow-hidden rounded-card border border-border bg-surface">
            {people.map((person) => (
              // `flex-wrap` with a `basis-44` link: at 320px the avatar, the follow
              // control, the message control and the dismiss control are wider than
              // the row, and the link — the only flexible child, and the one with
              // `min-w-0` — collapsed to 36px. The frame showed what the count did
              // not: no student's name on screen anywhere. Wrapping keeps every
              // control at its 44px box and hands the name the whole first line,
              // which is what a list of people is for.
              <li key={person.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3 py-2.5 last:border-b-0">
                <Link
                  href={`/profile/${person.username}`}
                  className="flex min-h-11 min-w-0 basis-44 flex-1 items-center gap-3 rounded-button focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="md" />
                  <span className="min-w-0">
                    <span className="block truncate text-small font-semibold text-fg">{person.fullName}</span>
                    <span className="block truncate text-tiny text-fg-muted">@{person.username}</span>
                    <span className="mt-0.5 flex items-center gap-1 text-tiny text-accent-ink">
                      <UserRound aria-hidden="true" className="size-3" />
                      {person.reason}
                    </span>
                  </span>
                </Link>
                {person.isFollowing ? (
                  <FollowButton username={person.username} initialFollowing />
                ) : (
                  <FollowButton username={person.username} initialFollowing={false} />
                )}
                <MessageIconButton username={person.username} fullName={person.fullName} />
                <button
                  type="button"
                  onClick={() => void dismiss(person)}
                  aria-label={`Not interested in ${person.fullName}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-full text-fg-subtle hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function PeopleSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex items-center gap-3 rounded-card border border-border bg-surface p-3">
          <Skeleton className="size-11" rounded="rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
