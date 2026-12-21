import Link from "next/link";
import { Clock3 } from "lucide-react";

/** Shown before a creation form when the account is still inside the wait. */
export function CreationWaitNotice({
  message,
  kind,
}: {
  message: string;
  kind: "community" | "event";
}) {
  const backHref = kind === "community" ? "/communities" : "/events";
  const backLabel = kind === "community" ? "Back to communities" : "Back to events";
  return (
    <section
      role="status"
      className="rounded-card border border-border bg-surface p-5 text-center"
      data-creation-wait={kind}
    >
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent-ink">
        <Clock3 aria-hidden="true" className="size-6" />
      </span>
      <h1 className="mt-3 text-h2 text-fg">
        {kind === "community" ? "Communities unlock soon" : "Events unlock soon"}
      </h1>
      <p className="mt-2 text-body font-semibold text-fg">{message}</p>
      <p className="mt-2 text-small text-fg-muted">
        New accounts wait a short while before creating {kind === "community" ? "communities" : "events"} so every campus
        starts with trusted content. Your profile is ready now — explore Pulse, join communities and RSVP to events in the
        meantime.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <Link
          href={backHref}
          className="inline-flex min-h-11 items-center rounded-button border border-border px-4 text-small font-semibold text-fg hover:bg-surface-2"
        >
          {backLabel}
        </Link>
        <Link
          href="/pulse"
          className="inline-flex min-h-11 items-center rounded-button bg-accent px-4 text-small font-semibold text-accent-fg hover:bg-accent-hover"
        >
          Go to Pulse
        </Link>
      </div>
    </section>
  );
}
