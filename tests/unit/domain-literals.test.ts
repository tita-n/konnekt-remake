import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { siteHost, supportEmailAddress } from "@/lib/site";

/**
 * The deployment domain is configuration, not source. This scan fails the
 * build if a domain literal creeps back into app code, scripts, workflows,
 * docs or discovery files. Test fixtures and the decision log are excluded:
 * they describe history and may name any host.
 */
const ROOT = path.resolve(__dirname, "../..");
const SCAN = [
  "src",
  "scripts",
  ".github",
  "public",
  "prisma",
  "docs",
  "content",
  "design",
  "README.md",
  "vercel.json",
  "next.config.ts",
];
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "test-results", "playwright-report"]);
const TEXT = /\.(?:ts|tsx|mts|mjs|cjs|js|json|md|yml|yaml|txt|prisma)$/i;
const FORBIDDEN = /getkonnekt\.com|konnekt\.ng/i;

function walk(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (TEXT.test(entry.name)) files.push(full);
  }
  return files;
}

function targets(): string[] {
  const files: string[] = [];
  for (const relative of SCAN) {
    const full = path.join(ROOT, relative);
    if (statSync(full).isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

describe("deployment domain literals", () => {
  it("never hardcodes a production domain in code, config or docs", () => {
    const offenders = targets().filter((file) => FORBIDDEN.test(readFileSync(file, "utf8")));
    expect(offenders.map((file) => path.relative(ROOT, file))).toEqual([]);
  });

  it("derives the public host and support address from APP_URL", () => {
    expect(siteHost("https://campus.example")).toBe("campus.example");
    expect(siteHost("not a url")).toBeNull();
    expect(siteHost("")).toBeNull();
    expect(supportEmailAddress("https://campus.example")).toBe("support@campus.example");
  });
});
