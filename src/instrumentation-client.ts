/**
 * Browser Sentry is loaded as a separate chunk only when a DSN is configured.
 * A static import of the SDK adds ~90 kB to the shared First Load JS of every
 * page, which the performance budget does not allow. The scrubber is small and
 * stays static so it is in place before any event is sent.
 */
import { scrubSentryBreadcrumb, scrubSentryEvent } from "./lib/observability/sentry-scrub";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();

if (dsn) {
  void import("@sentry/nextjs").then((Sentry) => {
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV || "development",
      release: (process.env.NEXT_PUBLIC_APP_RELEASE || "development").slice(0, 12),
      tracesSampleRate: 0.05,
      beforeSend: (event) => scrubSentryEvent(event) as typeof event | null,
      beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb) as typeof breadcrumb | null,
    });
  });
}

export function onRouterTransitionStart(
  ...args: Parameters<typeof import("@sentry/nextjs").captureRouterTransitionStart>
): void {
  if (!dsn) return;
  void import("@sentry/nextjs").then((Sentry) => Sentry.captureRouterTransitionStart(...args));
}
