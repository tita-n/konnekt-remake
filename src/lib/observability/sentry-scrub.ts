/**
 * Strict Sentry scrubbing.
 *
 * Sentry must never receive cookies, request bodies, arbitrary headers, user
 * ids or emails, message/post/notification text, or a URL with identifiers or
 * query strings. These helpers are pure so the rules can be tested with
 * realistic payloads before an event ever leaves the process.
 */

type Data = Record<string, unknown>;

const SAFE_HEADERS = new Set(["user-agent", "accept-language", "content-type", "content-length"]);
const SAFE_CONTEXTS = new Set(["trace", "runtime", "browser", "os", "device"]);
const SAFE_TAGS = new Set(["environment", "release", "runtime", "transaction"]);
const SAFE_BREADCRUMB_KEYS = new Set(["category", "level", "timestamp", "type"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUID = /^c[a-z0-9]{20,}$/i;
const LONG_ID = /^[0-9a-f]{16,}$/i;
const NUMERIC_ID = /^\d{4,}$/;

/** Reduce any URL to a route template: no origin, query, hash or identifiers. */
export function routeTemplateFromUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  let path = value;
  try {
    path = new URL(value, "https://placeholder.invalid").pathname;
  } catch {
    path = value.split(/[?#]/)[0] ?? value;
  }
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the encoded path if it is not valid percent-encoding.
  }
  const segments = path.split("/").map((segment) => {
    if (!segment) return segment;
    if (segment.includes("@")) return "[id]";
    if (UUID.test(segment) || CUID.test(segment) || LONG_ID.test(segment) || NUMERIC_ID.test(segment)) return "[id]";
    if (segment.length > 48) return "[id]";
    return segment;
  });
  const result = segments.join("/");
  return result.startsWith("/") ? result || "/" : `/${result}`;
}

function scrubHeaders(headers: unknown): Record<string, string> | undefined {
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return undefined;
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers as Data)) {
    if (!SAFE_HEADERS.has(name.toLowerCase())) continue;
    if (typeof value === "string") result[name.toLowerCase()] = value.slice(0, 256);
  }
  return Object.keys(result).length ? result : undefined;
}

function scrubException(exception: unknown): unknown {
  if (!exception || typeof exception !== "object") return exception;
  const values = (exception as Data).values;
  if (!Array.isArray(values)) return { values: [] };
  return {
    values: values.map((entry) => {
      if (!entry || typeof entry !== "object") return { type: "Error" };
      const value = entry as Data;
      const stacktrace = value.stacktrace && typeof value.stacktrace === "object" ? (value.stacktrace as Data) : undefined;
      const frames = Array.isArray(stacktrace?.frames)
        ? (stacktrace.frames as unknown[]).map((frame) => {
            if (!frame || typeof frame !== "object") return {};
            const data = frame as Data;
            // Local variables and source context can contain user text.
            return {
              filename: typeof data.filename === "string" ? routeTemplateFromUrl(data.filename) : undefined,
              function: typeof data.function === "string" ? data.function : undefined,
              lineno: typeof data.lineno === "number" ? data.lineno : undefined,
              colno: typeof data.colno === "number" ? data.colno : undefined,
              in_app: typeof data.in_app === "boolean" ? data.in_app : undefined,
            };
          })
        : undefined;
      return {
        type: typeof value.type === "string" ? value.type : "Error",
        // The exception value is free text and can contain a message body.
        value: typeof value.type === "string" ? value.type : "Error",
        mechanism: value.mechanism && typeof value.mechanism === "object" ? { type: (value.mechanism as Data).type } : undefined,
        stacktrace: frames ? { frames } : undefined,
      };
    }),
  };
}

function scrubBreadcrumb(breadcrumb: unknown): Data | null {
  if (!breadcrumb || typeof breadcrumb !== "object") return null;
  const data = breadcrumb as Data;
  const result: Data = {};
  for (const key of Object.keys(data)) {
    if (SAFE_BREADCRUMB_KEYS.has(key)) result[key] = data[key];
  }
  // Navigation breadcrumbs carry a URL; reduce it to a template.
  if (typeof data.data === "object" && data.data) {
    const from = (data.data as Data).from;
    const to = (data.data as Data).to;
    if (from || to) result.data = { from: routeTemplateFromUrl(from), to: routeTemplateFromUrl(to) };
  }
  return result;
}

export function scrubSentryEvent(event: unknown): unknown {
  if (!event || typeof event !== "object") return event;
  const source = event as Data;
  const result: Data = { ...source };

  delete result.message;
  delete result.user;
  delete result.server_name;
  delete result.modules;
  delete result.extra;
  delete result.attachments;
  delete result.logentry;

  if (source.request && typeof source.request === "object") {
    const request = source.request as Data;
    result.request = {
      method: typeof request.method === "string" ? request.method : undefined,
      url: routeTemplateFromUrl(request.url),
      headers: scrubHeaders(request.headers),
    };
  }

  if (source.exception) result.exception = scrubException(source.exception);

  if (Array.isArray(source.breadcrumbs)) {
    result.breadcrumbs = source.breadcrumbs.map(scrubBreadcrumb).filter((crumb): crumb is Data => crumb !== null);
  }

  if (source.contexts && typeof source.contexts === "object") {
    const contexts: Data = {};
    for (const [key, value] of Object.entries(source.contexts as Data)) {
      if (SAFE_CONTEXTS.has(key)) contexts[key] = value;
    }
    result.contexts = contexts;
  }

  if (source.tags && typeof source.tags === "object") {
    const tags: Data = {};
    for (const [key, value] of Object.entries(source.tags as Data)) {
      if (SAFE_TAGS.has(key)) tags[key] = value;
    }
    result.tags = tags;
  }

  if (source.transaction) result.transaction = routeTemplateFromUrl(source.transaction);
  if (typeof result.request === "object" && (result.request as Data)?.url === undefined) delete result.request;
  return result;
}

export function scrubSentryBreadcrumb(breadcrumb: unknown): Data | null {
  return scrubBreadcrumb(breadcrumb);
}

export interface SentryInitOptions {
  enabled: boolean;
  dsn?: string;
  environment: string;
  release: string;
  tracesSampleRate: number;
  sendDefaultPii: false;
  beforeSend: (event: unknown) => unknown;
  beforeBreadcrumb: (breadcrumb: unknown) => Data | null;
}

/** The build/release identifier, short enough for a Sentry tag. */
export function buildId(env: Record<string, string | undefined> = process.env): string {
  const raw = env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || env.APP_RELEASE || "development";
  return raw.slice(0, 12);
}

/**
 * Sentry is inert without a DSN. This is deliberately checked in a pure helper
 * so a missing DSN cannot accidentally enable an SDK with default PII settings.
 */
export function sentryOptions(
  env: Record<string, string | undefined> = process.env,
  side: "server" | "client" = "server",
): SentryInitOptions {
  const dsn = (side === "client" ? env.NEXT_PUBLIC_SENTRY_DSN : env.SENTRY_DSN)?.trim();
  return {
    enabled: Boolean(dsn),
    dsn: dsn || undefined,
    environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV || "development",
    release: buildId(env),
    // Errors are always captured; performance stays inside the free quota.
    tracesSampleRate: 0.05,
    sendDefaultPii: false,
    beforeSend: scrubSentryEvent,
    beforeBreadcrumb: scrubSentryBreadcrumb,
  };
}
