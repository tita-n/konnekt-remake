/**
 * Public site identity.
 *
 * The deployment's own domain is configured once, in APP_URL. Nothing in the
 * app may assume a particular production domain: a fork, a staging host and a
 * custom domain all work without code changes. Read process.env directly so
 * this module is safe in server components, route handlers and scripts.
 */
const FALLBACK_HOST = "localhost";

/** `https://example.org` -> `example.org`. Null when APP_URL is unset/invalid. */
export function siteHost(appUrl: string | undefined = process.env.APP_URL): string | null {
  if (!appUrl) return null;
  try {
    return new URL(appUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** APP_URL without a trailing slash, or null when it is unset/invalid. */
export function siteOrigin(appUrl: string | undefined = process.env.APP_URL): string | null {
  if (!appUrl) return null;
  try {
    return new URL(appUrl).origin;
  } catch {
    return null;
  }
}

/** Support address for a deployment, e.g. support@example.org. */
export function supportEmailAddress(appUrl: string | undefined = process.env.APP_URL): string {
  return `support@${siteHost(appUrl) ?? FALLBACK_HOST}`;
}

/** Sender address without the display name, e.g. hello@example.org. */
export function emailAddressFrom(value: string): string {
  return (value.match(/<([^>]+)>/)?.[1] ?? value).trim();
}

/** The mailto: contact published in security.txt. */
export function securityContactEmail(
  raw: Record<string, string | undefined> = process.env,
): string {
  const configured = raw.SECURITY_CONTACT_EMAIL?.trim();
  if (configured) return configured;
  return `security@${siteHost(raw.APP_URL) ?? FALLBACK_HOST}`;
}

/** RFC 9116 expiry: one year ahead of the build time, so deploys renew it. */
export function securityTxtExpiry(now: Date = new Date()): string {
  const expiry = new Date(now.getTime());
  expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  return expiry.toISOString();
}
