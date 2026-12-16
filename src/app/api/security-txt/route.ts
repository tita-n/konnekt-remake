import { securityContactEmail, siteOrigin } from "@/lib/site";

/**
 * security.txt is generated rather than committed so its Canonical, Policy,
 * Contact and Expires fields follow the deployment instead of being baked into
 * the repository. Expires is one year from the build time, so every deploy
 * renews it and it can never go stale. next.config.ts rewrites
 * /.well-known/security.txt here.
 */
export const dynamic = "force-static";

/** RFC 9116 recommends an expiry no more than a year ahead. */
export function securityTxtExpiry(now: Date = new Date()): string {
  const expiry = new Date(now.getTime());
  expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  return expiry.toISOString();
}

export function GET() {
  const origin = siteOrigin() ?? "";
  const contact = securityContactEmail();
  const body = [
    `Contact: mailto:${contact}`,
    `Expires: ${securityTxtExpiry()}`,
    "Preferred-Languages: en",
    ...(origin ? [`Canonical: ${origin}/.well-known/security.txt`, `Policy: ${origin}/legal/security`] : []),
    "",
  ].join("\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
