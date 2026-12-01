import Link from "next/link";
import { ArrowLeft, Clock } from "lucide-react";
import { AuthBrand, type AuthUniversity } from "@/components/auth/auth-brand";

export function AuthShell({
  title,
  description,
  children,
  backHref,
  backLabel = "Back",
  eyebrow,
  university,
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
  /** How long this step usually takes, shown beside the eyebrow. Never a statistic. */
  estimate?: string;
  /** A's one raised card around the form. Off where the form already brings its own panels. */
  card?: boolean;
}) {
  return (
    <div className="animate-fade-up">
      {/* The brand row carries the campus identity for every step after the
          selection, so no page needs its own university card. When the record
          has a distinct short name the full name goes under it — that is also
          the only place a screen-reader hears the university in full. */}
      {university ? (
        <AuthBrand
          university={university}
          subtitle={university.shortName === university.name ? undefined : university.name}
          className="mb-4"
        />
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
      {eyebrow || estimate ? (
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {eyebrow ? <p className="text-tiny font-bold uppercase tracking-[0.12em] text-accent-ink">{eyebrow}</p> : null}
          {estimate ? (
            <p className="inline-flex items-center gap-1 text-tiny font-medium text-fg-muted">
              <Clock aria-hidden="true" className="size-3.5 shrink-0" />
              {estimate}
            </p>
          ) : null}
        </div>
      ) : null}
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
