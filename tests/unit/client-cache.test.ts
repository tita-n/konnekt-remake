import { describe, expect, it } from "vitest";
import { CLIENT_CACHE_SCHEMA, clientCacheFresh, clientCacheKey } from "@/lib/offline/store";

describe("account-scoped client cache", () => {
  it("derives distinct keys per account, university, resource and variant", () => {
    const a = clientCacheKey("user-a", "uni-1", "feed", "all");
    expect(a).toBe(clientCacheKey("user-a", "uni-1", "feed", "all"));
    expect(a).not.toBe(clientCacheKey("user-b", "uni-1", "feed", "all"));
    expect(a).not.toBe(clientCacheKey("user-a", "uni-2", "feed", "all"));
    expect(a).not.toBe(clientCacheKey("user-a", "uni-1", "feed", "level"));
    expect(a).not.toBe(clientCacheKey("user-a", "uni-1", "events", "all"));
    expect(a).toContain(`v${CLIENT_CACHE_SCHEMA}:user-a:uni-1`);
    expect(a).not.toBe(clientCacheKey("user-a", "uni-1", "feed", "all", "scope-2"));
    expect(clientCacheKey("user-a", "uni-1", "feed", "all", "scope-2")).toContain(":scope-2");
  });

  it("changes the key when viewer scope changes", () => {
    const before = clientCacheKey("user-a", "uni-1", "events", "all", "scope-1");
    const after = clientCacheKey("user-a", "uni-1", "events", "all", "scope-2");
    expect(before).not.toBe(after);
    expect(before.endsWith(":scope-1")).toBe(true);
    expect(after.endsWith(":scope-2")).toBe(true);
  });

  it("expires after the freshness window", () => {
    expect(
      clientCacheFresh({ savedAt: new Date().toISOString() } as never, 30_000),
    ).toBe(true);
    expect(
      clientCacheFresh({ savedAt: new Date(Date.now() - 60_000).toISOString() } as never, 30_000),
    ).toBe(false);
  });
});
