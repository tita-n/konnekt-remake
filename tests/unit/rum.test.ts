import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bucketIndex, bucketValue, ingestSchema, percentileFromBuckets, rating } from "@/lib/perf/rum";
import { pickSample, shouldMeasure } from "@/lib/perf/policy";

const event = {
  routeTemplate: "/c/[slug]",
  metric: "lcp",
  value: 2100,
  connectionClass: "4g",
  buildId: "build-123",
};

describe("RUM schema", () => {
  it("accepts a template-only event and rejects private fields", () => {
    expect(ingestSchema.safeParse({ events: [event] }).success).toBe(true);
    expect(ingestSchema.safeParse({ events: [{ ...event, userId: "u1" }] }).success).toBe(false);
    expect(ingestSchema.safeParse({ events: [{ ...event, url: "/c/real-slug?x=1" }] }).success).toBe(false);
    expect(ingestSchema.safeParse({ events: [{ ...event, ip: "1.2.3.4" }] }).success).toBe(false);
    expect(ingestSchema.safeParse({ events: [{ ...event, routeTemplate: "/c/real-slug" }] }).success).toBe(false);
    expect(ingestSchema.safeParse({ events: [{ ...event, metric: "email" }] }).success).toBe(false);
    expect(ingestSchema.safeParse({ events: [{ ...event, value: Number.POSITIVE_INFINITY }] }).success).toBe(false);
    expect(ingestSchema.safeParse({ events: new Array(21).fill(event) }).success).toBe(false);
  });

  it("keeps the aggregate table free of identifiers and raw payloads", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const model = schema.slice(schema.indexOf("model PerformanceAggregate"), schema.indexOf("model AuditLog"));
    expect(model).toContain("routeTemplate");
    expect(model).toContain("buckets");
    expect(model).not.toMatch(/userId|sessionId|email|ip(Address)?\s|url\s|path\s|query|userAgent/);
  });
});

describe("RUM math and client policy", () => {
  it("samples 25 percent and is inert in Data saver, offline or without beacon", () => {
    expect(pickSample(0)).toBe(true);
    expect(pickSample(0.2499)).toBe(true);
    expect(pickSample(0.25)).toBe(false);
    expect(pickSample(0.9)).toBe(false);
    expect(shouldMeasure({ sampled: true, saveData: false, online: true, hasBeacon: true })).toBe(true);
    expect(shouldMeasure({ sampled: true, saveData: true, online: true, hasBeacon: true })).toBe(false);
    expect(shouldMeasure({ sampled: true, saveData: false, online: false, hasBeacon: true })).toBe(false);
    expect(shouldMeasure({ sampled: true, saveData: false, online: true, hasBeacon: false })).toBe(false);
    expect(shouldMeasure({ sampled: false, saveData: false, online: true, hasBeacon: true })).toBe(false);
  });

  it("buckets, percentiles and ratings are stable", () => {
    const buckets = { "2": 10, "4": 10, "6": 10 };
    expect(percentileFromBuckets(buckets, 50)).toBe(4);
    expect(percentileFromBuckets(buckets, 95)).toBe(6);
    expect(percentileFromBuckets({}, 95)).toBeNull();
    expect(bucketIndex("lcp", 2100)).toBe(5);
    expect(bucketValue("lcp", 5)).toBe(2500);
    expect(bucketIndex("cls", 0.12)).toBe(3);
    expect(rating("lcp", 2000)).toBe("good");
    expect(rating("lcp", 3000)).toBe("needs-improvement");
    expect(rating("lcp", 5000)).toBe("poor");
    expect(rating("cls", 0.2)).toBe("needs-improvement");
  });

  it("maps a real pathname to a template without keeping identifiers", async () => {
    const { routeTemplate } = await import("@/lib/perf/routes");
    expect(routeTemplate("/c/software-engineering")).toBe("/c/[slug]");
    expect(routeTemplate("/p/abc123")).toBe("/p/[id]");
    expect(routeTemplate("/profile/chinedu_okafor")).toBe("/profile/[username]");
    expect(routeTemplate("/p/abc123?tab=comments")).toBe("/p/[id]");
    expect(routeTemplate("/unknown/real-id")).toBe("/other");
  });
});
