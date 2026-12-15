import { randomBytes } from "node:crypto";
import { z } from "zod";

const optionalString = z.string().trim().optional().transform((v) => (v === "" ? undefined : v));
const postgresUrl = z
  .string()
  .min(1)
  .refine((value) => /^postgres(ql)?:\/\//i.test(value), "must be a postgres:// or postgresql:// URL");
const httpsUrl = optionalString.refine(
  (value) => value === undefined || /^https:\/\//i.test(value),
  "must be an https:// URL",
);

/**
 * One schema for the app and `check:env`. Validation deliberately returns issue
 * paths only, never values, so a CI log cannot leak a secret.
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: z
      .string()
      .url()
      .refine((value) => !value.endsWith("/"), "must not end with a trailing slash")
      .default("http://localhost:3000"),
    DATABASE_URL: postgresUrl,
    DIRECT_URL: optionalString.refine(
      (value) => value === undefined || /^postgres(ql)?:\/\//i.test(value),
      "must be a postgres:// or postgresql:// URL",
    ),
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    RATE_LIMIT_MULTIPLIER: z.coerce.number().min(1).max(10).default(1),
    TURNSTILE_BYPASS: z
      .enum(["0", "1"])
      .default("0")
      .transform((v) => v === "1"),
    RESEND_API_KEY: optionalString,
    EMAIL_FROM: z.string().default("Konnekt <no-reply@localhost>").refine((value) => value.includes("@"), "must contain an email address"),
    EMAIL_REDIRECT_TO: optionalString,
    /// The provider's free plan allows ~100/day and ~3,000/month. Stay below
    /// both so a busy signup day cannot silently break security mail.
    EMAIL_DAILY_BUDGET: z.coerce.number().int().min(0).max(100_000).default(90),
    EMAIL_MONTHLY_BUDGET: z.coerce.number().int().min(0).max(1_000_000).default(2700),
    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,
    UPSTASH_REDIS_REST_URL: httpsUrl,
    UPSTASH_REDIS_REST_TOKEN: optionalString,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: optionalString,
    TURNSTILE_SECRET_KEY: optionalString,
    NEXT_PUBLIC_SENTRY_DSN: optionalString.refine(
      (value) => value === undefined || /^https?:\/\//i.test(value),
      "must be an http(s) DSN",
    ),
    SENTRY_DSN: optionalString.refine(
      (value) => value === undefined || /^https?:\/\//i.test(value),
      "must be an http(s) DSN",
    ),
    SENTRY_ENVIRONMENT: optionalString,
    /// Exact Sentry ingest hostname used in the CSP (for example
    /// o123.ingest.sentry.io). A hostname, never a URL or wildcard.
    SENTRY_INGEST_HOST: optionalString.refine(
      (value) => value === undefined || /^[a-z0-9.-]+$/i.test(value),
      "must be a bare hostname",
    ),
    /// Contact address published in /.well-known/security.txt.
    SECURITY_CONTACT_EMAIL: optionalString.refine(
      (value) => value === undefined || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
      "must be an email address",
    ),
    SEED_PLATFORM_ADMIN_EMAIL: optionalString,
    /// Explicit production choice: push (ably) or the adaptive polling sync.
    REALTIME_MODE: z.enum(["ably", "polling"]).optional(),
    /// Ably server key with publish and token-issuing rights. Never public.
    ABLY_API_KEY: optionalString,
    /// Web Push (VAPID). The public key is handed to the client, never built in.
    VAPID_PUBLIC_KEY: optionalString,
    VAPID_PRIVATE_KEY: optionalString,
    VAPID_SUBJECT: z.string().default("mailto:no-reply@localhost"),
    /// Bearer secret for the notification dispatcher and reminder scheduler.
    NOTIFICATION_DISPATCH_SECRET: optionalString,
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== "production" || isBuildPhase()) return;
    if (value.TURNSTILE_BYPASS) {
      ctx.addIssue({ code: "custom", message: "TURNSTILE_BYPASS must be off in production", path: ["TURNSTILE_BYPASS"] });
    }
    const required: Array<[keyof typeof value, string]> = [
      ["UPSTASH_REDIS_REST_URL", "rate limiting"],
      ["UPSTASH_REDIS_REST_TOKEN", "rate limiting"],
      ["CLOUDINARY_CLOUD_NAME", "private ID card storage"],
      ["CLOUDINARY_API_KEY", "private ID card storage"],
      ["CLOUDINARY_API_SECRET", "private ID card storage"],
      ["TURNSTILE_SECRET_KEY", "bot protection"],
      ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "bot protection"],
      ["RESEND_API_KEY", "transactional email"],
    ];
    for (const [key, purpose] of required) {
      if (!value[key]) {
        ctx.addIssue({ code: "custom", message: `${key} is required in production (${purpose})`, path: [key] });
      }
    }
    if (!value.REALTIME_MODE) {
      ctx.addIssue({
        code: "custom",
        message: "REALTIME_MODE is required in production (choose ably or polling)",
        path: ["REALTIME_MODE"],
      });
    }
    if (value.REALTIME_MODE === "ably" && !value.ABLY_API_KEY) {
      ctx.addIssue({
        code: "custom",
        message: "ABLY_API_KEY is required in production when REALTIME_MODE=ably",
        path: ["ABLY_API_KEY"],
      });
    }
  });

function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === "phase-production-build";
}

export type Env = z.infer<typeof envSchema>;

export function formatEnvIssues(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`).join("\n");
}

/**
 * The staging events diagnostic imports the app's services, so it also loads
 * the validated env module, but it never authenticates. Outside production it
 * may run without AUTH_SECRET; this process gets a random one-off secret so
 * every consumer sees a complete env and the diagnostic job needs no
 * credential it cannot use. Production still requires the real secret.
 */
export function isReadOnlyDiagnostic(raw: Record<string, string | undefined> = process.env): boolean {
  if (raw.NODE_ENV === "production") return false;
  return raw.EVENTS_DIAGNOSTIC_ENV === "staging" || raw.EVENTS_DIAGNOSTIC_LOCAL === "1";
}

export function validateEnvironment(raw: Record<string, string | undefined> = process.env): Env {
  const input =
    isReadOnlyDiagnostic(raw) && !raw.AUTH_SECRET
      ? { ...raw, AUTH_SECRET: randomBytes(32).toString("hex") }
      : raw;
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration:\n${formatEnvIssues(parsed.error)}`);
  }
  return parsed.data;
}
