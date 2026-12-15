import type { EnvironmentProblem } from "./adapters";

/**
 * Production-only validation profile.
 *
 * `productionEnvironmentProblems` in `adapters.ts` is the boot-critical subset
 * shared with the staging deploy. This profile is stricter: it is what
 * `npm run check:env -- production` must pass before a production deploy. It
 * reports variable names and static reasons only, never values.
 */
type Env = Record<string, string | undefined>;

export interface ProductionProfileOptions {
  /**
   * Expected public host, without a scheme. Defaults to PRODUCTION_DOMAIN,
   * then to the host in APP_URL: the production domain is configured once,
   * never repeated in code.
   */
  expectedHost?: string;
  /** Require APP_URL to be the production host (true for a production deploy). */
  requireProductionHost?: boolean;
}

const HOSTNAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function productionProfileProblems(
  env: Env = process.env,
  options: ProductionProfileOptions = {},
): EnvironmentProblem[] {
  const expectedHost = (
    options.expectedHost ??
    env.PRODUCTION_DOMAIN?.trim() ??
    hostOf(env.APP_URL) ??
    ""
  ).toLowerCase();
  const problems: EnvironmentProblem[] = [];
  const add = (name: string, reason: string) => problems.push({ name, reason });
  const value = (name: string) => env[name]?.trim() ?? "";
  const present = (name: string) => Boolean(value(name));

  const required: Array<[string, string]> = [
    ["DATABASE_URL", "the pooled Neon production connection"],
    ["DIRECT_URL", "the unpooled Neon production connection used by migrations"],
    ["AUTH_SECRET", "session and CSRF signing"],
    ["APP_URL", "absolute links and request origin checks"],
    ["EMAIL_FROM", "transactional email"],
    ["RESEND_API_KEY", "transactional email via Resend"],
    ["CLOUDINARY_CLOUD_NAME", "private ID card storage via Cloudinary"],
    ["CLOUDINARY_API_KEY", "private ID card storage via Cloudinary"],
    ["CLOUDINARY_API_SECRET", "private ID card storage via Cloudinary"],
    ["UPSTASH_REDIS_REST_URL", "rate limiting via Upstash"],
    ["UPSTASH_REDIS_REST_TOKEN", "rate limiting via Upstash"],
    ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "bot protection via Turnstile"],
    ["TURNSTILE_SECRET_KEY", "bot protection via Turnstile"],
    ["REALTIME_MODE", "an explicit realtime transport"],
    ["NOTIFICATION_DISPATCH_SECRET", "the notification scheduler"],
    ["VAPID_PUBLIC_KEY", "Web Push"],
    ["VAPID_PRIVATE_KEY", "Web Push"],
    ["VAPID_SUBJECT", "the Web Push contact"],
    ["SENTRY_DSN", "server error monitoring"],
    ["NEXT_PUBLIC_SENTRY_DSN", "browser error monitoring"],
    ["SENTRY_ENVIRONMENT", "the error-monitoring environment label"],
    ["SENTRY_INGEST_HOST", "the exact Sentry ingest host in the CSP"],
    ["SECURITY_CONTACT_EMAIL", "the security.txt contact"],
  ];
  const missing = new Set(required.filter(([name]) => !present(name)).map(([name]) => name));
  for (const [name, purpose] of required) {
    if (missing.has(name)) add(name, `is required in production (${purpose})`);
  }
  if (env.REALTIME_MODE === "ably" && !present("ABLY_API_KEY")) {
    add("ABLY_API_KEY", "is required in production when REALTIME_MODE=ably");
  }

  const check = (name: string, valid: boolean, reason: string) => {
    if (missing.has(name) || !present(name)) return;
    if (!valid) add(name, reason);
  };

  check("DATABASE_URL", /^postgres(ql)?:\/\//i.test(value("DATABASE_URL")), "must be a postgres:// or postgresql:// URL");
  check("DIRECT_URL", /^postgres(ql)?:\/\//i.test(value("DIRECT_URL")), "must be a postgres:// or postgresql:// URL");
  check("AUTH_SECRET", value("AUTH_SECRET").length >= 32, "must be at least 32 characters");
  check("NOTIFICATION_DISPATCH_SECRET", value("NOTIFICATION_DISPATCH_SECRET").length >= 32, "must be at least 32 characters");
  check("APP_URL", /^https:\/\//i.test(value("APP_URL")) && !value("APP_URL").endsWith("/"), "must be an https:// URL with no trailing slash");
  check("EMAIL_FROM", EMAIL.test((value("EMAIL_FROM").match(/<([^>]+)>/)?.[1] ?? value("EMAIL_FROM")).trim()), "must contain an email address");
  check("UPSTASH_REDIS_REST_URL", /^https:\/\//i.test(value("UPSTASH_REDIS_REST_URL")), "must be an https:// URL");
  check("VAPID_PUBLIC_KEY", value("VAPID_PUBLIC_KEY").length >= 64, "must be a base64url VAPID public key");
  check("VAPID_PRIVATE_KEY", value("VAPID_PRIVATE_KEY").length >= 32, "must be a base64url VAPID private key");
  check("VAPID_SUBJECT", /^mailto:[^\s]+@[^\s]+$/i.test(value("VAPID_SUBJECT")), "must be a mailto: address");
  check("SENTRY_DSN", /^https?:\/\//i.test(value("SENTRY_DSN")), "must be an http(s) DSN");
  check("NEXT_PUBLIC_SENTRY_DSN", /^https?:\/\//i.test(value("NEXT_PUBLIC_SENTRY_DSN")), "must be an http(s) DSN");
  check("SENTRY_ENVIRONMENT", value("SENTRY_ENVIRONMENT").toLowerCase() === "production", "must be production");
  check(
    "SENTRY_INGEST_HOST",
    HOSTNAME.test(value("SENTRY_INGEST_HOST")) && !value("SENTRY_INGEST_HOST").includes("/") && !value("SENTRY_INGEST_HOST").includes(":"),
    "must be a bare hostname such as o123.ingest.sentry.io",
  );
  check("SECURITY_CONTACT_EMAIL", EMAIL.test(value("SECURITY_CONTACT_EMAIL")), "must be an email address");
  check("REALTIME_MODE", ["ably", "polling"].includes(value("REALTIME_MODE")), "must be ably or polling");

  if (options.requireProductionHost && present("APP_URL") && expectedHost) {
    try {
      const host = new URL(value("APP_URL")).hostname.toLowerCase();
      if (host !== expectedHost && host !== `www.${expectedHost}`) {
        add("APP_URL", `must be the production host ${expectedHost}`);
      }
    } catch {
      // The https/no-trailing-slash check above already reports a malformed URL.
    }
  }

  if (env.TURNSTILE_BYPASS === "1") add("TURNSTILE_BYPASS", "must be 0 in production");
  if (env.PUSH_TEST_ALLOWED === "1") add("PUSH_TEST_ALLOWED", "must not be enabled in production");
  if (env.ALLOW_DEMO_SEED === "1") add("ALLOW_DEMO_SEED", "demo seeding is forbidden in production");
  if (env.SEED_PLATFORM_ADMIN_EMAIL && present("SEED_PLATFORM_ADMIN_EMAIL")) {
    // Harmless by itself, but a production bootstrap uses explicit workflow
    // inputs and a demo seed must never be reachable. Flag it so the operator
    // notices a copied staging environment.
    add("SEED_PLATFORM_ADMIN_EMAIL", "is a demo-seed variable and must not be set in production");
  }

  return problems;
}

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isValidHexColor(value: string): boolean {
  return HEX_COLOR.test(value);
}
