"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

/**
 * A client error in any route shows a recovery screen, never a blank page.
 * The message deliberately carries no error text or stack: a bug in a render
 * path must not become a way to read implementation detail.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Keep the digest for support without rendering it on small screens.
    console.error("Route error", error.digest ?? "no-digest");
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-lg flex-col items-center justify-center px-4 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-surface-2 text-warning">
        <AlertTriangle aria-hidden="true" className="size-7" />
      </span>
      <h1 className="mt-4 text-h2 text-fg">Something went wrong</h1>
      <p className="mt-2 text-body text-fg-muted">
        This page could not finish loading. Your data is safe. Reload the page, or go back to Pulse and try again.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex min-h-11 items-center gap-2 rounded-button bg-accent px-4 text-small font-semibold text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <RefreshCw aria-hidden="true" className="size-4" />
          Reload
        </button>
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-11 items-center rounded-button border border-border px-4 text-small font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          Try again
        </button>
        <Link
          href="/pulse"
          className="inline-flex min-h-11 items-center rounded-button px-4 text-small font-semibold text-accent-ink underline-offset-2 hover:underline"
        >
          Go to Pulse
        </Link>
      </div>
      {error.digest ? <p className="mt-5 text-tiny text-fg-subtle">Reference: {error.digest}</p> : null}
    </main>
  );
}
