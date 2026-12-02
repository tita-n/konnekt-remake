import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { flushRumNow, pendingRumCount, readAggregates, recordRum } from "@/lib/perf/aggregate";

const at = new Date("2026-12-01T10:37:00.000Z");

beforeAll(async () => {
  await platformDb.performanceAggregate.deleteMany({});
});

afterAll(async () => {
  await platformDb.performanceAggregate.deleteMany({});
  await platformDb.$disconnect();
});

describe("RUM aggregate writes", () => {
  it("stores only one histogram row per route/metric/hour/class/region and merges increments", async () => {
    recordRum(
      [
        { routeTemplate: "/pulse", metric: "lcp", value: 2100, connectionClass: "4g", buildId: "b" },
        { routeTemplate: "/pulse", metric: "lcp", value: 2600, connectionClass: "4g", buildId: "b" },
        { routeTemplate: "/pulse", metric: "lcp", value: 4200, connectionClass: "4g", buildId: "b" },
      ],
      at,
      "fra1",
    );
    expect(pendingRumCount()).toBe(1);
    await flushRumNow();

    const rows = await platformDb.performanceAggregate.findMany({ where: { routeTemplate: "/pulse" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.region).toBe("fra1");
    expect(Object.values(rows[0]?.buckets as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(3);

    recordRum(
      [{ routeTemplate: "/pulse", metric: "lcp", value: 2600, connectionClass: "4g", buildId: "b" }],
      at,
      "fra1",
    );
    await flushRumNow();
    const merged = await readAggregates(new Date(at.getTime() - 2 * 60 * 60 * 1000));
    expect(merged).toHaveLength(1);
    expect(Object.values(merged[0]!.buckets).reduce((a, b) => a + b, 0)).toBe(4);
  });
});
