import { describe, expect, it } from "vitest";
import {
  routeTemplateFromUrl,
  scrubSentryEvent,
  sentryOptions,
} from "@/lib/observability/sentry-scrub";

const MESSAGE = "Chinedu said: meet me behind the faculty at 6, my number is 0803 000 0000";
const EMAIL = "chinedu.okafor@student.unilag.edu.ng";
const COOKIE = "konnekt_session=super-secret-session-token";
const SESSION_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

const EVENT = {
  event_id: "abc",
  message: MESSAGE,
  transaction: `/inbox/${SESSION_ID}?q=${encodeURIComponent(EMAIL)}`,
  release: "abc123",
  environment: "production",
  server_name: "vercel-node-1",
  user: { id: "user_cuid_123", email: EMAIL, ip_address: "203.0.113.9", username: "chinedu" },
  request: {
    method: "POST",
    url: `https://getkonnekt.com/api/messages/${SESSION_ID}?email=${encodeURIComponent(EMAIL)}`,
    query_string: `email=${encodeURIComponent(EMAIL)}`,
    cookies: { konnekt_session: "super-secret-session-token" },
    headers: {
      Cookie: COOKIE,
      Authorization: "Bearer secret-token",
      "X-Forwarded-For": "203.0.113.9",
      "User-Agent": "Mozilla/5.0",
      "Content-Type": "application/json",
    },
    data: { body: MESSAGE, email: EMAIL },
  },
  exception: {
    values: [
      {
        type: "Error",
        value: `Could not send message: ${MESSAGE}`,
        stacktrace: {
          frames: [
            {
              filename: "app:///inbox/[id]/page.js",
              function: "sendMessage",
              lineno: 10,
              colno: 2,
              vars: { body: MESSAGE, email: EMAIL },
              context_line: `const email = "${EMAIL}"`,
            },
          ],
        },
      },
    ],
  },
  breadcrumbs: [
    { category: "console", level: "error", message: MESSAGE, data: { body: MESSAGE } },
    { category: "navigation", level: "info", data: { from: `/inbox/${SESSION_ID}`, to: `/profile/${EMAIL}` } },
  ],
  extra: { email: EMAIL, message: MESSAGE, cookie: COOKIE },
  tags: { userId: "user_cuid_123", email: EMAIL, environment: "production", release: "abc123" },
  contexts: {
    trace: { trace_id: "1" },
    profile: { email: EMAIL },
    state: { body: MESSAGE },
  },
};

describe("Sentry scrubbing", () => {
  it("removes every realistic personal-data payload", () => {
    const result = JSON.stringify(scrubSentryEvent(EVENT));
    for (const secret of [MESSAGE, EMAIL, COOKIE, SESSION_ID, "super-secret-session-token", "203.0.113.9", "secret-token", "user_cuid_123"]) {
      expect(result).not.toContain(secret);
    }
  });

  it("keeps only useful, non-personal structure", () => {
    const event = scrubSentryEvent(EVENT) as Record<string, unknown>;
    expect(event.message).toBeUndefined();
    expect(event.user).toBeUndefined();
    expect(event.extra).toBeUndefined();
    expect(event.server_name).toBeUndefined();
    expect(event.request).toMatchObject({ method: "POST", url: "/api/messages/[id]" });
    const request = event.request as Record<string, unknown>;
    expect(request.cookies).toBeUndefined();
    expect(request.data).toBeUndefined();
    expect(request.query_string).toBeUndefined();
    expect(request.headers).toEqual({ "user-agent": "Mozilla/5.0", "content-type": "application/json" });
    expect(JSON.stringify(event.exception)).toContain("\"type\":\"Error\"");
    expect(event.tags).toEqual({ environment: "production", release: "abc123" });
    expect(Object.keys(event.contexts as object)).toEqual(["trace"]);
  });

  it("turns identifiers and query strings into route templates", () => {
    expect(routeTemplateFromUrl(`https://getkonnekt.com/inbox/${SESSION_ID}?x=1`)).toBe("/inbox/[id]");
    expect(routeTemplateFromUrl("/p/123456")).toBe("/p/[id]");
    expect(routeTemplateFromUrl("/c/software-engineering")).toBe("/c/software-engineering");
    expect(routeTemplateFromUrl("not a url")).toBe("/not a url");
  });

  it("is inert without a DSN", () => {
    const server = sentryOptions({ NODE_ENV: "production" }, "server");
    expect(server.enabled).toBe(false);
    expect(server.dsn).toBeUndefined();
    const client = sentryOptions({ NEXT_PUBLIC_SENTRY_DSN: "" }, "client");
    expect(client.enabled).toBe(false);
    expect(server.tracesSampleRate).toBe(0.05);
    expect(server.sendDefaultPii).toBe(false);
  });

  it("uses the correct DSN per side and a short release", () => {
    const server = sentryOptions(
      { SENTRY_DSN: "https://k@o1.ingest.sentry.io/1", VERCEL_GIT_COMMIT_SHA: "abcdef0123456789" },
      "server",
    );
    expect(server.enabled).toBe(true);
    expect(server.release).toBe("abcdef012345");
    expect(sentryOptions({ NEXT_PUBLIC_SENTRY_DSN: "x" }, "client").enabled).toBe(true);
  });
});
