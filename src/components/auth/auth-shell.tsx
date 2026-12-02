import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function AuthShell({
  title,
  description,
  children,
  backHref,
  backLabel = "Back",
  eyebrow,
  brand,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  eyebrow?: string;
  brand?: { name: string; shortName: string; logoUrl: string | null; accentColor: string; status: string };
}) {
  return (
    <div className="animate-fade-up">
      {brand ? (
        <div className="mb-5 flex items-center gap-3 rounded-card border border-border bg-surface px-3.5 py-3" style={{ borderColor: brand.accentColor }}>
          {brand.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoUrl} alt="" width={40} height={40} className="size-10 rounded-[12px] object-cover" />
          ) : (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] text-small font-bold text-white" style={{ background: brand.accentColor }} aria-hidden="true">
              {brand.shortName.slice(0, 2).toUpperCase()}
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate text-small font-semibold text-fg">{brand.name}</span>
            <span className="block text-[0.75rem] text-fg-subtle">
              {brand.status === "ACTIVE" ? "Campus login" : brand.status === "WAITLIST" ? "Verification is not open yet" : "This campus is switched off"}
            </span>
          </span>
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
      {description ? <div className="mt-2 text-body text-fg-muted">{description}</div> : null}
      <div className="mt-6">{children}</div>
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
