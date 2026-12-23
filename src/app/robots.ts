import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site";

/**
 * The marketing landing page is crawlable. Every authenticated app route is
 * not. `Disallow: /` with explicit allows is the least error-prone form: a new
 * app route is private automatically instead of being indexed until somebody
 * remembers to add it here.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
    rules: [
      {
        userAgent: "*",
        allow: ["/$", "/legal/", "/manifest.webmanifest", "/icons/"],
        disallow: "/",
      },
    ],
  };
}
