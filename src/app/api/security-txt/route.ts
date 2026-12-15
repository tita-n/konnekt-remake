import { securityContactEmail, siteOrigin } from "@/lib/site";

/**
 * security.txt is generated rather than committed so its Canonical, Policy and
 * Contact fields follow APP_URL instead of a domain baked into the repository.
 * next.config.ts rewrites /.well-known/security.txt here.
 */
export const dynamic = "force-static";

export function GET() {
  const origin = siteOrigin() ?? "";
  const contact = securityContactEmail();
  const body = [
    `Contact: mailto:${contact}`,
    "Expires: 2027-12-31T23:59:59.000Z",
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
