import Link from "next/link";
import { LogoMark, Wordmark } from "@/components/brand/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {/*
        Direction A: the brand row is the app's identity and the header's only
        job, so it does not repeat the promise sentence under itself on every
        screen. The row sticks — the same `glass` + hairline treatment as the
        post-detail header — so a long sign-up page never leaves the student
        without a way back to the logo. `py` replaces the old top-only padding:
        a sticky row with no bottom padding clips its own 44px target at the
        scroll edge. The mark is one step smaller than the desktop size, because
        these screens are read on phones first.
      */}
      <header className="sticky top-0 z-20 mx-auto flex w-full max-w-5xl items-center justify-between border-b border-border/60 glass px-5 py-3 sm:px-8 sm:py-4">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-button" aria-label="Konnekt home">
          <LogoMark className="size-8 text-accent sm:size-9" />
          <Wordmark className="text-[1.0625rem] sm:text-[1.125rem]" />
        </Link>
        <Link href="/legal/terms" className="inline-flex min-h-11 min-w-11 items-center px-1 text-small text-fg-subtle underline-offset-4 hover:text-fg hover:underline">
          Terms
        </Link>
      </header>
      {/* The top padding is the short side — the forms bring their own spacing,
          and it is the bottom clearance that matters on a phone. */}
      <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-10 pt-6 sm:px-0 sm:pt-10">
        {children}
      </main>
    </div>
  );
}
