"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, Search, UserRoundPlus } from "lucide-react";
import type { SessionUser } from "@/lib/auth/guards";
import { cn } from "@/lib/utils";
import { UniversityShieldMark } from "@/components/brand/logo";
import { AccountMenu } from "./account-menu";

const iconLink =
  "relative inline-flex size-11 items-center justify-center rounded-full text-fg-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function TopBar({
  user,
  university,
  unreadNotifications = 0,
}: {
  user: Pick<SessionUser, "fullName" | "username" | "photoUrl" | "roles" | "status">;
  university: Pick<SessionUser["university"], "shortName" | "logoUrl" | "name">;
  unreadNotifications?: number;
}) {
  const [scrolled, setScrolled] = useState(false);
  const [count, setCount] = useState(unreadNotifications);
  const etag = useRef<string | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setCount(unreadNotifications);
  }, [unreadNotifications]);

  // The bell refreshes on focus and on a slow visible-only cadence. It reuses
  // the existing session; no second realtime connection is opened.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/notifications/count", {
          headers: etag.current ? { "If-None-Match": etag.current } : undefined,
          signal: controller.signal,
          cache: "no-store",
        });
        if (response.status === 304) return;
        if (!response.ok) return;
        const next = response.headers.get("ETag");
        if (next) etag.current = next;
        const body = (await response.json()) as { count?: number };
        if (!cancelled && typeof body.count === "number") setCount(body.count);
      } catch {
        // The badge keeps its last value; the next focus retries.
      }
    };
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => {
      cancelled = true;
      controller.abort();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.clearInterval(timer);
    };
  }, []);

  return (
    <header
      className={cn(
        "glass sticky top-0 z-40 border-x-0 border-t-0 border-b transition-colors duration-150",
        scrolled ? "border-border/80" : "border-transparent",
      )}
    >
      <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-2 px-4">
        <Link
          href="/pulse"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-button pr-2"
          aria-label={`${university.name} home`}
        >
          <UniversityShieldMark logoUrl={university.logoUrl} shortName={university.shortName} className="size-7" />
          <span className="truncate font-display text-h2 font-bold text-fg">
            {university.shortName}
          </span>
        </Link>

        <div className="flex items-center gap-0.5">
          <Link href="/people" aria-label="Discover people" title="Discover people" className={iconLink}>
            <UserRoundPlus aria-hidden="true" className="size-6" strokeWidth={2} />
          </Link>
          <Link href="/search" aria-label="Search Konnekt" title="Search" className={iconLink}>
            <Search aria-hidden="true" className="size-6" strokeWidth={2} />
          </Link>
          <Link href="/notifications" aria-label="Notifications" title="Notifications" className={iconLink}>
            <Bell aria-hidden="true" className="size-6" strokeWidth={2} />
            {count > 0 ? (
              <span className="absolute right-1 top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-chip bg-danger-btn px-1 text-[0.6875rem] font-semibold leading-none tabular-nums text-white ring-2 ring-surface">
                {count > 99 ? "99+" : count}
              </span>
            ) : null}
          </Link>
          <AccountMenu
            name={user.fullName}
            username={user.username}
            photoUrl={user.photoUrl}
            canAdminister={user.roles.some(
              (role) => role.role !== "PLATFORM_ADMIN" && role.role !== "OFFICIAL" && role.role !== "MODERATOR",
            )}
            isPlatformAdmin={user.roles.some((role) => role.role === "PLATFORM_ADMIN")}
          />
        </div>
      </div>
    </header>
  );
}
