// Static dead-link audit: every literal in-app link must resolve to a page in
// src/app. Dynamic segments are matched positionally; template expressions are
// skipped here because the Playwright crawler checks them against a live seed.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const APP_DIR = "src/app";
const SOURCE_DIRS = ["src"];
const LINK_RE = /\b(?:href|redirect|push|replace|revalidatePath)\s*[=(]\s*(["'`])(\/[^"'`\s]*)\1/g;

const pages = [];
function walkPages(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      walkPages(full);
      continue;
    }
    // Route handlers (`route.ts`) are valid link targets too.
    if (entry !== "page.tsx" && entry !== "route.ts") continue;
    const relative = path.relative(APP_DIR, dir);
    const segments = relative
      .split(path.sep)
      .filter((part) => part && !part.startsWith("(") && !part.startsWith("@"));
    const route = `/${segments.join("/")}`.replace(/\[[^\]]+\]/g, "*");
    pages.push(route === "/*" ? "/" : route);
  }
}
walkPages(APP_DIR);

const files = [];
function walkSource(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walkSource(full);
    else if (/\.(ts|tsx|mjs)$/.test(entry)) files.push(full);
  }
}
for (const dir of SOURCE_DIRS) walkSource(dir);

function isRoute(href) {
  return (
    href === "/" ||
    pages.some((page) => {
      const want = href.split("/").filter(Boolean);
      const have = page.split("/").filter(Boolean);
      return want.length === have.length && have.every((part, index) => part === "*" || part === want[index]);
    })
  );
}

const ignored = /^\/(api|_next|_vercel)(\/|$)|\.(?:png|jpe?g|gif|svg|webp|ico|txt|xml|json|webmanifest|pdf|mp4)$/i;
const dead = new Map();

for (const file of files) {
  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(LINK_RE)) {
    const raw = match[2];
    // `/c/${slug}` is a complete template, not a literal `/c/`.
    if (raw.endsWith("/") || raw.includes("${")) continue;
    const pathname = raw.split(/[?#]/)[0];
    if (!pathname || pathname.startsWith("//") || ignored.test(pathname)) continue;
    if (isRoute(pathname)) continue;
    const line = source.slice(0, match.index).split("\n").length;
    const key = `${pathname} (${file}:${line})`;
    dead.set(key, true);
  }
}

if (dead.size > 0) {
  console.error(`Dead in-app links: ${dead.size}`);
  for (const key of dead.keys()) console.error(`  ${key}`);
  process.exit(1);
}

console.log(`Dead-link audit passed: ${pages.length} routes, no dead literal links.`);
