import { z } from "zod";
import { ROUTE_TEMPLATES, type RouteTemplate } from "./routes";

export { ROUTE_TEMPLATES };

/**
 * Privacy-safe real-user monitoring contract. This module is imported by both
 * the browser reporter and the ingest route; it deliberately contains no user,
 * university, session or URL notion.
 */
export const METRICS = [
  "ttfb",
  "fcp",
  "lcp",
  "inp",
  "cls",
  "tap_post",
  "tap_comment",
  "tap_react",
  "tap_rsvp",
  "tap_tab",
] as const;

export const CONNECTION_CLASSES = ["wifi", "4g", "3g", "2g", "slow-2g", "unknown"] as const;
export const REALTIME_MODES = ["ably", "polling", "none"] as const;

export type { RouteTemplate };
export type RumMetric = (typeof METRICS)[number];
export type ConnectionClass = (typeof CONNECTION_CLASSES)[number];
export type RealtimeMode = (typeof REALTIME_MODES)[number];

export const eventSchema = z
  .object({
    routeTemplate: z.enum(ROUTE_TEMPLATES),
    metric: z.enum(METRICS),
    value: z.number().finite().min(0).max(120_000),
    connectionClass: z.enum(CONNECTION_CLASSES),
    buildId: z.string().trim().min(1).max(40),
    coldStart: z.boolean().optional(),
    realtimeMode: z.enum(REALTIME_MODES).optional(),
  })
  .strict();

export const ingestSchema = z
  .object({
    events: z.array(eventSchema).min(1).max(20),
  })
  .strict();

export type RumEvent = z.infer<typeof eventSchema>;

/** Fixed bucket edges in the metric's unit (ms, except CLS which is scaled x1000). */
const EDGES: Record<RumMetric, readonly number[]> = {
  ttfb: [100, 200, 300, 500, 700, 1000, 1500, 2000, 3000, 5000, 8000, 12000],
  fcp: [200, 400, 700, 1000, 1500, 2000, 3000, 4000, 6000, 10000],
  lcp: [300, 600, 1000, 1500, 2000, 2500, 3000, 4000, 6000, 10000],
  inp: [50, 100, 150, 200, 300, 500, 800, 1200, 2000, 4000],
  cls: [10, 50, 100, 150, 250, 400, 700, 1000, 2000],
  tap_post: [100, 200, 300, 500, 800, 1200, 2000, 4000, 8000],
  tap_comment: [100, 200, 300, 500, 800, 1200, 2000, 4000, 8000],
  tap_react: [50, 100, 150, 250, 400, 700, 1200, 2000, 4000],
  tap_rsvp: [100, 200, 300, 500, 800, 1200, 2000, 4000, 8000],
  tap_tab: [50, 100, 200, 300, 500, 800, 1200, 2000, 4000],
};

export function bucketIndex(metric: RumMetric, value: number): number {
  const scaled = metric === "cls" ? Math.round(value * 1000) : value;
  const edges = EDGES[metric];
  const found = edges.findIndex((edge) => scaled <= edge);
  return found === -1 ? edges.length : found;
}

export function percentileFromBuckets(
  buckets: Record<string, number>,
  percentile: number,
): number | null {
  const entries = Object.entries(buckets)
    .map(([index, count]) => ({ index: Number(index), count: Number(count) }))
    .filter((row) => Number.isFinite(row.index) && Number.isFinite(row.count) && row.count > 0)
    .sort((a, b) => a.index - b.index);
  const total = entries.reduce((sum, row) => sum + row.count, 0);
  if (total === 0) return null;
  const target = Math.ceil((percentile / 100) * total);
  let seen = 0;
  for (const row of entries) {
    seen += row.count;
    if (seen >= target) return row.index;
  }
  return entries.at(-1)?.index ?? null;
}

/** Representative value for a bucket index: its upper edge (or last edge). */
export function bucketValue(metric: RumMetric, index: number): number {
  const edges = EDGES[metric];
  const value = edges[Math.min(index, edges.length - 1)] ?? edges.at(-1) ?? 0;
  return metric === "cls" ? value / 1000 : value;
}

export function rating(metric: RumMetric, value: number): "good" | "needs-improvement" | "poor" {
  const limits: Partial<Record<RumMetric, [number, number]>> = {
    lcp: [2500, 4000],
    inp: [200, 500],
    cls: [0.1, 0.25],
    ttfb: [800, 1800],
    fcp: [1800, 3000],
  };
  const pair = limits[metric];
  if (!pair) return value <= 300 ? "good" : value <= 1000 ? "needs-improvement" : "poor";
  if (value <= pair[0]) return "good";
  if (value <= pair[1]) return "needs-improvement";
  return "poor";
}

export function metricLabel(metric: RumMetric): string {
  return {
    ttfb: "TTFB",
    fcp: "FCP",
    lcp: "LCP",
    inp: "INP",
    cls: "CLS",
    tap_post: "Tap → post visible",
    tap_comment: "Tap → comment visible",
    tap_react: "Tap → reaction visible",
    tap_rsvp: "Tap → RSVP visible",
    tap_tab: "Tap → tab visible",
  }[metric];
}
