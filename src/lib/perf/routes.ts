export const ROUTE_TEMPLATES = [
  "/",
  "/pulse",
  "/communities",
  "/c/[slug]",
  "/events",
  "/e/[id]",
  "/p/[id]",
  "/profile/[username]",
  "/profile/me",
  "/login",
  "/signup",
  "/signup/[slug]",
  "/verify",
  "/suspended",
  "/settings",
  "/search",
  "/notifications",
  "/inbox",
  "/compose",
  "/other",
] as const;

export type RouteTemplate = (typeof ROUTE_TEMPLATES)[number];

/** Map a real pathname to a template without keeping any identifier. */
export function routeTemplate(pathname: string): RouteTemplate {
  pathname = pathname.split("?")[0] ?? "/";
  if (pathname === "/" || pathname === "") return "/";
  if (pathname === "/pulse") return "/pulse";
  if (pathname === "/communities") return "/communities";
  if (/^\/c\/[^/]+$/.test(pathname)) return "/c/[slug]";
  if (pathname === "/events") return "/events";
  if (/^\/e\/[^/]+$/.test(pathname)) return "/e/[id]";
  if (/^\/p\/[^/]+$/.test(pathname)) return "/p/[id]";
  if (pathname === "/profile/me") return "/profile/me";
  if (/^\/profile\/[^/]+$/.test(pathname)) return "/profile/[username]";
  if (pathname === "/login") return "/login";
  if (pathname === "/signup") return "/signup";
  if (/^\/signup\/[^/]+/.test(pathname)) return "/signup/[slug]";
  if (pathname.startsWith("/status")) return "/verify";
  if (pathname === "/suspended") return "/suspended";
  if (pathname.startsWith("/settings")) return "/settings";
  if (pathname === "/search") return "/search";
  if (pathname === "/notifications") return "/notifications";
  if (pathname === "/inbox") return "/inbox";
  if (pathname === "/compose") return "/compose";
  return "/other";
}
