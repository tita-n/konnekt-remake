"use client";

import { useState } from "react";
import { CalendarDays, MapPin } from "lucide-react";
import { apiDelete, apiPost } from "@/lib/posts/client";
import type { EventCardRsvp, PostEventCardView } from "@/lib/posts/types";

function when(card: PostEventCardView): string {
  try {
    return new Intl.DateTimeFormat("en-NG", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: card.timezone,
    }).format(new Date(card.startsAt));
  } catch {
    return new Date(card.startsAt).toLocaleString();
  }
}

/**
 * The event card embedded in a shared feed post. When the viewer cannot see
 * the event it renders a generic card with no title, date or venue, so a hidden
 * event and a nonexistent one look identical.
 */
export function EventShareCard({ card }: { card: PostEventCardView }) {
  const [rsvp, setRsvp] = useState<EventCardRsvp>(card.viewerRsvp);
  const [busy, setBusy] = useState<"GOING" | "INTERESTED" | "CANCEL" | null>(null);
  const [goingCount, setGoingCount] = useState(card.goingCount);
  const [error, setError] = useState<string | null>(null);

  if (card.unavailable) {
    return (
      <div className="mt-3 rounded-[14px] border border-dashed border-border bg-surface-2 px-4 py-4 text-small text-fg-muted">
        This event is not available to you.
      </div>
    );
  }

  const cancelled = card.status === "CANCELLED";
  const canRsvp = !cancelled && card.status === "SCHEDULED" && new Date(card.endsAt).getTime() > Date.now();

  async function act(status: "GOING" | "INTERESTED") {
    if (busy) return;
    setBusy(status);
    setError(null);
    try {
      const result = await apiPost<{ status: EventCardRsvp; goingCount: number }>(
        `/api/events/${card.id}/rsvp`,
        { status },
      );
      setRsvp(result.status);
      setGoingCount(result.goingCount);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save your RSVP.");
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    if (busy) return;
    setBusy("CANCEL");
    setError(null);
    try {
      await apiDelete(`/api/events/${card.id}/rsvp`);
      setRsvp(null);
      setGoingCount((count) => Math.max(0, count - 1));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't cancel your RSVP.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-3 overflow-hidden rounded-[14px] border border-border bg-surface-2">
      <a href={`/events/${card.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus">
        {card.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.coverUrl} alt="" className="h-28 w-full object-cover" />
        ) : null}
        <div className="space-y-1.5 px-3.5 py-3">
          {cancelled ? (
            <span className="inline-flex rounded-chip bg-danger-soft px-2 py-0.5 text-tiny font-semibold text-danger">
              Cancelled
            </span>
          ) : null}
          <p className="text-small font-semibold text-fg">{card.title}</p>
          <p className="flex items-center gap-1.5 text-tiny text-fg-muted">
            <CalendarDays aria-hidden="true" className="size-3.5" />
            {when(card)}
          </p>
          <p className="flex items-center gap-1.5 text-tiny text-fg-muted">
            <MapPin aria-hidden="true" className="size-3.5" />
            {card.venueName}
          </p>
          <p className="text-tiny text-fg-subtle">{goingCount} going</p>
        </div>
      </a>
      {canRsvp ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-3.5 py-2.5">
          {rsvp === "GOING" ? (
            <>
              <span className="text-tiny font-semibold text-success-solid">You&apos;re going</span>
              <button
                type="button"
                onClick={() => void cancel()}
                disabled={busy !== null}
                className="min-h-11 rounded-full px-3 text-tiny font-semibold text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Cancel RSVP
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void act("GOING")}
                disabled={busy !== null}
                className="min-h-11 rounded-full bg-accent px-3.5 text-tiny font-semibold text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {busy === "GOING" ? "Saving…" : "I'm going"}
              </button>
              <button
                type="button"
                onClick={() => void act("INTERESTED")}
                disabled={busy !== null}
                className="min-h-11 rounded-full border border-border px-3.5 text-tiny font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {rsvp === "INTERESTED" ? "Interested" : "Interested?"}
              </button>
            </>
          )}
        </div>
      ) : null}
      {error ? <p className="px-3.5 pb-2.5 text-tiny text-danger">{error}</p> : null}
    </div>
  );
}
