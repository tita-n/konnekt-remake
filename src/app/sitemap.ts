import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site";

/**
 * Only public, crawlable pages belong here. Authenticated app routes are
 * deliberately omitted and are disallowed in robots.txt by default.
 */
const PUBLIC_PATHS = [
  "/",
  "/legal/terms",
  "/legal/privacy",
  "/legal/community-rules",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin() ?? "http://localhost:3000";
  return PUBLIC_PATHS.map((path) => ({
    url: `${origin}${path === "/" ? "/" : path}`,
    changeFrequency: path === "/" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : 0.3,
  }));
}
