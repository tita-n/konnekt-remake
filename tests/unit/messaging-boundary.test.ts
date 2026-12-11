import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(process.cwd(), "src");

function sourceFiles(dir: string): string[] {
  const output: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) output.push(...sourceFiles(full));
    else if (full.endsWith(".ts") || full.endsWith(".tsx")) output.push(full);
  }
  return output;
}

const WRITE_PATTERNS = [
  /\.conversation\.create\b/,
  /\.conversation\.update\b/,
  /\.conversation\.delete\b/,
  /\.conversation\.upsert\b/,
  /\.conversationMember\.create\b/,
  /\.conversationMember\.createMany\b/,
  /\.conversationMember\.update\b/,
  /\.conversationMember\.updateMany\b/,
  /\.conversationMember\.delete\b/,
  /\.conversationMember\.upsert\b/,
  /\.message\.create\b/,
  /\.message\.createMany\b/,
];

/**
 * Conversation, membership and message creation must go through the messaging
 * service, where the one authorization decision lives. Later edits/deletes by
 * moderation and account deletion are separate, audited operations and are
 * listed explicitly rather than silently allowed.
 */
const ALLOWED = new Set([
  path.join("lib", "services", "messaging.ts"),
]);

describe("messaging write boundary", () => {
  it("only the messaging service creates conversations, memberships and messages", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(ROOT)) {
      const relative = path.relative(ROOT, file);
      if (ALLOWED.has(relative)) continue;
      const source = readFileSync(file, "utf8");
      if (WRITE_PATTERNS.some((pattern) => pattern.test(source))) offenders.push(relative);
    }
    expect(offenders).toEqual([]);
  });

  it("the messaging service is the only caller of the decision, not a UI shortcut", () => {
    const callers: string[] = [];
    for (const file of sourceFiles(ROOT)) {
      const source = readFileSync(file, "utf8");
      if (source.includes("canStartOrContinueConversation(")) {
        callers.push(path.relative(ROOT, file));
      }
    }
    expect(callers.sort()).toEqual([
      path.join("lib", "domain", "messaging-authorization.ts"),
      // Legacy pure callers delegate through the same function.
      path.join("lib", "domain", "messaging.ts"),
      path.join("lib", "services", "messaging.ts"),
    ]);
  });
});
