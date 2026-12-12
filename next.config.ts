import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import { withSentryConfig } from "@sentry/nextjs/config";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  // The dev server serves uncompiled workers; production builds the worker.
  disable: process.env.NODE_ENV === "development",
  register: false,
  // Never cache HTML or RSC payloads on navigation; the user-specific feed is
  // kept in a per-account IndexedDB store and cleared on logout.
  cacheOnNavigation: false,
  reloadOnOnline: true,
  additionalPrecacheEntries: [{ url: "/offline", revision: null }],
});

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Inlined at build so browser Sentry tags the release without exposing any
  // other environment value.
  env: {
    NEXT_PUBLIC_APP_RELEASE: process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "",
  },
  devIndicators: false,
  // Ably ships an ES5 browser bundle that Next's SWC pass mis-parses when it is
  // treated as an external node module; transpiling keeps it in the client graph.
  transpilePackages: ["ably"],
  outputFileTracingRoot: __dirname,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // ID card uploads are compressed client-side; this is a safety ceiling.
      bodySizeLimit: "8mb",
    },
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
          },
        ],
      },
    ];
  },
};

const baseConfig = withSerwist(nextConfig);

// Source maps are uploaded only when the production build supplies the Sentry
// token, and deleted from the output after upload so they are never served.
// Local, CI and staging builds skip the wrapper entirely.
const sentryConfigured = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
);

export default sentryConfigured
  ? withSentryConfig(baseConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: true,
      widenClientFileUpload: true,
      sourcemaps: { deleteSourcemapsAfterUpload: true },
    })
  : baseConfig;
