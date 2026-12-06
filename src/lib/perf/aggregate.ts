import "server-only";
import { randomUUID } from "node:crypto";
// Real-user aggregates are infrastructure-wide, not tenant-scoped.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { bucketIndex, type RumEvent, type RumMetric } from "./rum";

interface Pending {
  routeTemplate: string;
  metric: RumMetric;
  hour: Date;
  connectionClass: string;
  region: string;
  realtimeMode: string;
  buckets: Record<number, number>;
}

const pending = new Map<string, Pending>();
let lastFlushAt = 0;
let lastPurgeAt = 0;

const FLUSH_INTERVAL_MS = 60_000;
const RETENTION_DAYS = 30;

function hourKey(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCMinutes(0, 0, 0);
  return copy;
}

function keyOf(
  row: Pick<Pending, "routeTemplate" | "metric" | "hour" | "connectionClass" | "region" | "realtimeMode">,
): string {
  return `${row.routeTemplate}|${row.metric}|${row.hour.toISOString()}|${row.connectionClass}|${row.region}|${row.realtimeMode}`;
}

/** Buffer events in instance memory. No raw event is ever written to Postgres. */
export function recordRum(events: readonly RumEvent[], now = new Date(), region = "unknown"): void {
  const hour = hourKey(now);
  for (const event of events) {
    const row: Pending = {
      routeTemplate: event.routeTemplate,
      metric: event.metric,
      hour,
      connectionClass: event.connectionClass,
      region: region.slice(0, 20) || "unknown",
      realtimeMode: event.realtimeMode ?? "none",
      buckets: {},
    };
    const key = keyOf(row);
    const existing = pending.get(key) ?? row;
    const index = bucketIndex(event.metric, event.value);
    existing.buckets[index] = (existing.buckets[index] ?? 0) + 1;
    pending.set(key, existing);
  }
}

async function flush(): Promise<void> {
  if (pending.size === 0) return;
  const rows = [...pending.values()];
  pending.clear();
  lastFlushAt = Date.now();
  for (const row of rows) {
    const buckets = Object.fromEntries(Object.entries(row.buckets).map(([index, count]) => [String(index), count]));
    try {
      await platformDb.$executeRaw`
        INSERT INTO "PerformanceAggregate" ("id", "routeTemplate", "metric", "hour", "connectionClass", "region", "realtimeMode", "buckets", "updatedAt")
        VALUES (${randomUUID()}, ${row.routeTemplate}, ${row.metric}, ${row.hour}, ${row.connectionClass}, ${row.region}, ${row.realtimeMode}, ${JSON.stringify(buckets)}::jsonb, NOW())
        ON CONFLICT ("routeTemplate", "metric", "hour", "connectionClass", "region", "realtimeMode")
        DO UPDATE SET
          "buckets" = (
            SELECT jsonb_object_agg(key, total)
            FROM (
              SELECT key, sum(value::int)::int AS total
              FROM (
                SELECT key, value::int AS value FROM jsonb_each_text("PerformanceAggregate"."buckets")
                UNION ALL
                SELECT key, value::int AS value FROM jsonb_each_text(EXCLUDED."buckets")
              ) merged
              GROUP BY key
            ) summed
          ),
          "updatedAt" = NOW()`;
    } catch (error) {
      console.error("[rum] aggregate flush failed", error instanceof Error ? error.message : "unknown");
    }
  }

  if (Date.now() - lastPurgeAt > 60 * 60 * 1000) {
    lastPurgeAt = Date.now();
    await platformDb.performanceAggregate
      .deleteMany({ where: { hour: { lt: new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000) } } })
      .catch(() => undefined);
  }
}

/** Flush at most once per minute; called from ingest without blocking the response. */
export function flushIfDue(): void {
  if (Date.now() - lastFlushAt < FLUSH_INTERVAL_MS) return;
  void flush();
}

/** Test/ops helper. */
export async function flushRumNow(): Promise<void> {
  await flush();
}

export function pendingRumCount(): number {
  return pending.size;
}

export interface AggregateSeries {
  routeTemplate: string;
  metric: string;
  connectionClass: string;
  buckets: Record<string, number>;
}

export async function readAggregates(since: Date): Promise<AggregateSeries[]> {
  const rows = await platformDb.performanceAggregate.findMany({
    where: { hour: { gte: since } },
    select: { routeTemplate: true, metric: true, connectionClass: true, buckets: true },
    orderBy: { hour: "desc" },
  });
  const merged = new Map<string, AggregateSeries>();
  for (const row of rows) {
    const key = `${row.routeTemplate}|${row.metric}|${row.connectionClass}`;
    const existing = merged.get(key) ?? {
      routeTemplate: row.routeTemplate,
      metric: row.metric,
      connectionClass: row.connectionClass,
      buckets: {},
    };
    const buckets = (row.buckets ?? {}) as Record<string, unknown>;
    for (const [index, count] of Object.entries(buckets)) {
      if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) continue;
      existing.buckets[index] = (existing.buckets[index] ?? 0) + count;
    }
    merged.set(key, existing);
  }
  return [...merged.values()];
}
