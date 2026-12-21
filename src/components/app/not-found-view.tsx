"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ArrowLeft, Compass } from "lucide-react";
import { ClayIllustration } from "@/components/ui/clay-illustrations";
import { buttonStyles } from "@/components/ui/button-styles";

export function NotFoundView() {
  useEffect(() => {
    document.title = "Page not found · Konnekt";
  }, []);

  return (
    <main id="main" className="flex min-h-dvh flex-col bg-bg text-fg">
      <header className="glass sticky top-0 z-20 border-b border-border/80 border-x-0 border-t-0">
        <div className="mx-auto flex h-14 max-w-feed items-center gap-2 px-2">
          <Link
            href="/"
            aria-label="Back to home"
            className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-surface-2"
          >
            <ArrowLeft aria-hidden="true" className="size-5" />
          </Link>
          <p className="flex-1 text-center font-display text-h2 font-bold">Konnekt</p>
          <span className="size-11" aria-hidden="true" />
        </div>
      </header>
      <section className="mx-auto mt-14 flex max-w-md flex-col items-center px-5 text-center">
        <ClayIllustration kind="unavailableEnvelope" />
        <h1 className="mt-5 font-display text-h1 font-bold text-fg">Page not found</h1>
        <p className="mt-2 text-body text-fg-muted">
          This page doesn&apos;t exist, or it isn&apos;t available to you.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/pulse"
            className={buttonStyles({ variant: "primary", size: "lg", className: "min-w-[180px] rounded-full px-8" })}
          >
            <Compass aria-hidden="true" className="size-4" />
            Go to Pulse
          </Link>
          <Link
            href="/"
            className={buttonStyles({ variant: "secondary", size: "lg", className: "rounded-full px-6" })}
          >
            Home
          </Link>
        </div>
      </section>
    </main>
  );
}
