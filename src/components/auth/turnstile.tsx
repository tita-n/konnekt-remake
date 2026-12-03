"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "error-callback"?: () => void;
          "expired-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "flexible" | "compact";
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

/**
 * Cloudflare's minimum width for the `flexible` widget. Below it the widget
 * cannot be rendered narrower than 300px, and a card that is 240px wide on a
 * 320px phone (the page's `px-5` plus the auth card's padding) makes the
 * verification band stick out past the viewport — the 320px audit pass measured
 * exactly that as a horizontal overflow on `<html>`, with no element of ours to
 * blame. So the component asks for the compact size instead of overflowing:
 * 130px wide, the size Cloudflare documents for narrow containers.
 */
const FLEXIBLE_MIN_WIDTH = 300;

/**
 * Cloudflare Turnstile. Tokens are single-use; `resetKey` changing resets the
 * widget after a failed submission.
 */
export function Turnstile({
  siteKey,
  onToken,
  resetKey = 0,
  theme = "auto",
}: {
  siteKey: string;
  onToken: (token: string | null) => void;
  resetKey?: number;
  theme?: "light" | "dark" | "auto";
}) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState<"flexible" | "compact">("flexible");

  // Measure the slot we were given, not the viewport: the widget's only real
  // constraint is the width its container can hold.
  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const measure = () => setSize(host.clientWidth >= FLEXIBLE_MIN_WIDTH ? "flexible" : "compact");
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const render = useCallback(() => {
    if (!window.turnstile || !container.current) return;
    // Re-rendering (a resize crossing the 300px floor) replaces the widget, and
    // the token it held is dropped with it — `onToken(null)` below.
    if (widgetId.current) window.turnstile.remove(widgetId.current);
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      theme,
      size,
      callback: (token) => onToken(token),
      "error-callback": () => onToken(null),
      "expired-callback": () => onToken(null),
    });
  }, [onToken, siteKey, theme, size]);

  useEffect(() => {
    if (ready) render();
  }, [ready, render]);

  useEffect(() => {
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
      onToken(null);
    }
    // Only reset when the parent asks (after a failed submit).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  if (!siteKey) return null;

  return (
    <div>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <div ref={container} aria-label="Human verification" />
    </div>
  );
}
