"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonStyles } from "./button";
import { ClayIllustration } from "./clay-illustrations";

/**
 * Friendly state for a read-only rate limit. Read surfaces must never throw a
 * 500 or silently disappear when a burst is rejected; they show this state with
 * the server's Retry-After instead.
 */
export function RateLimitedState({
  retryAfter,
  title = "Slow down for a moment",
  description = "You've made a lot of requests in a short time. Your place is saved; try again shortly.",
  onRetry,
  className,
}: {
  retryAfter: number;
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const initial = Math.max(1, Math.ceil(retryAfter));
  const [seconds, setSeconds] = useState(initial);

  useEffect(() => {
    setSeconds(initial);
  }, [initial]);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  const retry = () => {
    if (onRetry) onRetry();
    else router.refresh();
  };

  return (
    <div className={cn("flex flex-col items-center px-6 py-12 text-center", className)} role="status" aria-live="polite">
      <ClayIllustration kind="hourglass" />
      <h2 className="mt-4 font-display text-h2 font-bold text-fg">{title}</h2>
      <p className="mt-1.5 max-w-xs text-small text-fg-muted">{description}</p>
      <p className="mt-2 text-small font-medium text-fg">Try again in {seconds} second{seconds === 1 ? "" : "s"}.</p>
      <button
        type="button"
        onClick={retry}
        disabled={seconds > 0}
        className={buttonStyles({ variant: "primary", size: "lg", className: "mt-5 px-7" })}
      >
        <RefreshCw aria-hidden="true" className="size-4" />
        {seconds > 0 ? `Try again in ${seconds}s` : "Try again"}
      </button>
    </div>
  );
}
