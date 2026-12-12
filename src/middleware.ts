import { NextResponse, type NextRequest } from "next/server";

/**
 * Strict CSP with a per-request nonce. Next injects the nonce into its own
 * bootstrap scripts when it sees the CSP header. Styles use inline allowances
 * for React style attributes; there are no inline event handlers anywhere.
 */
/**
 * Exact third-party hosts, never wildcards. Ably's default endpoints and its
 * five documented fallback hosts are listed explicitly; the Sentry ingest host
 * comes from SENTRY_INGEST_HOST (for example o123.ingest.sentry.io) so the CSP
 * matches the production project without a *.sentry.io wildcard.
 */
const ABLY_CONNECT_HOSTS = [
  "https://rest.ably.io",
  "wss://realtime.ably.io",
  "wss://a.ably-realtime.com",
  "wss://b.ably-realtime.com",
  "wss://c.ably-realtime.com",
  "wss://d.ably-realtime.com",
  "wss://e.ably-realtime.com",
];

function sentryIngestOrigin(): string | null {
  const host = process.env.SENTRY_INGEST_HOST?.trim();
  if (!host || !/^[a-z0-9.-]+$/i.test(host)) return null;
  return `https://${host}`;
}

function buildCsp(nonce: string, isDev: boolean): string {
  const turnstile = "https://challenges.cloudflare.com";
  const realtime = process.env.REALTIME_MODE === "ably" ? ABLY_CONNECT_HOSTS : [];
  const sentry = sentryIngestOrigin();
  const connect = ["'self'", turnstile, "https://api.cloudinary.com", ...realtime, ...(sentry ? [sentry] : [])];
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${turnstile}${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://res.cloudinary.com",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}${isDev ? " ws: wss:" : ""}`,
    `frame-src ${turnstile}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ];
  if (isDev) directives.pop();
  return directives.join("; ");
}

export function middleware(request: NextRequest) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const isDev = process.env.NODE_ENV !== "production";

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", buildCsp(nonce, isDev));

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", buildCsp(nonce, isDev));
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  );
  if (!isDev) {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and the service worker bundles.
    "/((?!_next/static|_next/image|favicon.ico|icons/|sw.js|swe-worker|manifest.webmanifest|offline).*)",
  ],
};
