import Link from "next/link";
import { ArrowLeft, Clock } from "lucide-react";
import { AuthBrand, type AuthUniversity } from "@/components/auth/auth-brand";
import { cn } from "@/lib/utils";

export function AuthShell({
  title,
  description,
  children,
  backHref,
  backLabel = "Back",
  eyebrow,
  university,
  brandCaption,
  estimate,
  card = false,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  eyebrow?: string;
  /** Null until a university is chosen — see `auth-brand.tsx` for the two states. */
  university?: AuthUniversity | null;
  /** State label on the brand row, e.g. "Campus login". Only the frames that
      read the campus before signing in need it; the sign-up steps are already
      inside a chosen campus, so a status line there would be noise. */
  brandCaption?: React.ReactNode;
  /** How long this step usually takes, shown beside the eyebrow. Never a statistic. */
  estimate?: string;
  /** A's one raised card around the form. Off where the form already brings its own panels. */
  card?: boolean;
}) {
  return (
    <div className="animate-fade-up">
      {/* A puts the brand and the time estimate on one row above everything
          else, so the campus identity never shares a line with the back link —
          both are inline-level, and on a phone they used to collide. When the
          record has a distinct short name the full name goes under it, so the
          mark is never the only place a campus is named. The estimate wraps
          below the brand instead of being hidden on small screens: it is the
          line that tells a reader whether they can finish this now. */}
      {university ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <AuthBrand
            university={university}
            subtitle={university.shortName === university.name ? undefined : university.name}
            caption={brandCaption}
          />
          {estimate ? <Estimate text={estimate} /> : null}
        </div>
      ) : estimate ? (
        <div className="mb-1.5">
          <Estimate text={estimate} wide />
        </div>
      ) : null}
      {backHref ? (
        <Link
          href={backHref}
          className="mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-button text-small font-semibold text-fg-muted transition hover:text-fg"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {backLabel}
        </Link>
      ) : null}
      {eyebrow ? <p className="mb-1.5 text-tiny font-bold uppercase tracking-[0.12em] text-accent-ink">{eyebrow}</p> : null}
      <h1 className="text-h1 text-fg">{title}</h1>
      {/* A's promise panel: the reassurance sits in the tint, once, instead of
          being repeated under every card. `--accent-soft-fg` is the pair the
          token was made for, so the line stays legible on both themes. */}
      {description ? (
        <div className="mt-3 rounded-card bg-accent-soft px-3.5 py-3 text-small leading-relaxed text-accent-soft-fg">{description}</div>
      ) : null}
      {card ? (
        <div className="mt-5 rounded-card border border-border bg-surface p-4 shadow-raised">{children}</div>
      ) : (
        <div className="mt-6">{children}</div>
      )}
    </div>
  );
}

function Estimate({ text, wide = false }: { text: string; wide?: boolean }) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-1 text-tiny font-medium text-fg-muted",
        // On the row beside the brand the text may wrap; on its own it should not
        // leave the icon stranded on a line of its own.
        wide ? "max-w-full" : "max-w-full md:max-w-none",
      )}
    >
      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
      {text}
    </p>
  );
}

export function FormMessage({ error, message }: { error?: string | null; message?: string | null }) {
  if (!error && !message) return null;
  return (
    <div
      role={error ? "alert" : "status"}
      className={
        error
          ? "rounded-card border border-danger/40 bg-danger-soft px-3.5 py-3 text-small font-medium text-danger"
          : "rounded-card border border-success/30 bg-success-soft px-3.5 py-3 text-small font-medium text-success"
      }
    >
      {error ?? message}
    </div>
  );
}
