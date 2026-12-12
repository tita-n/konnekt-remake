import "server-only";
import * as Sentry from "@sentry/nextjs";
import { scrubSentryBreadcrumb, scrubSentryEvent, sentryOptions } from "./sentry-scrub";

/**
 * Server-side Sentry initialisation. It lives beside the server-only Prisma
 * client rather than in `instrumentation.ts`, because a dynamic import in the
 * instrumentation hook is bundled into the edge middleware and adds ~47 kB to
 * every request. This module is never reachable from the edge or the browser,
 * and it is inert when no DSN is configured.
 */
const options = sentryOptions(process.env, "server");
if (options.enabled) {
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    tracesSampleRate: options.tracesSampleRate,
    beforeSend: (event) => scrubSentryEvent(event) as typeof event | null,
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb) as typeof breadcrumb | null,
  });
}
