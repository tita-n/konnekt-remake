import "server-only";
import { readAggregates } from "@/lib/perf/aggregate";
import {
  bucketValue,
  metricLabel,
  percentileFromBuckets,
  rating,
  type RumMetric,
} from "@/lib/perf/rum";

export interface PerformanceRow {
  routeTemplate: string;
  metric: RumMetric;
  metricLabel: string;
  connectionClass: string;
  samples: number;
  p50: number | null;
  p75: number | null;
  p95: number | null;
  rating: "good" | "needs-improvement" | "poor" | "unknown";
}

export async function getPerformanceReport(hours: 24 | 168): Promise<PerformanceRow[]> {
  const series = await readAggregates(new Date(Date.now() - hours * 60 * 60 * 1000));
  return series
    .map((row) => {
      const metric = row.metric as RumMetric;
      const samples = Object.values(row.buckets).reduce((sum, count) => sum + count, 0);
      const p50Index = percentileFromBuckets(row.buckets, 50);
      const p75Index = percentileFromBuckets(row.buckets, 75);
      const p95Index = percentileFromBuckets(row.buckets, 95);
      const p75 = p75Index === null ? null : bucketValue(metric, p75Index);
      return {
        routeTemplate: row.routeTemplate,
        metric,
        metricLabel: metricLabel(metric),
        connectionClass: row.connectionClass,
        samples,
        p50: p50Index === null ? null : bucketValue(metric, p50Index),
        p75,
        p95: p95Index === null ? null : bucketValue(metric, p95Index),
        rating: p75 === null ? ("unknown" as const) : rating(metric, p75),
      };
    })
    .filter((row) => row.samples > 0)
    .sort((a, b) => a.routeTemplate.localeCompare(b.routeTemplate) || a.metric.localeCompare(b.metric) || a.connectionClass.localeCompare(b.connectionClass));
}

export function performanceCsv(rows: PerformanceRow[]): string {
  const header = "route_template,metric,connection_class,samples,p50,p75,p95,rating";
  const body = rows.map((row) =>
    [row.routeTemplate, row.metric, row.connectionClass, row.samples, row.p50 ?? "", row.p75 ?? "", row.p95 ?? "", row.rating]
      .map((value) => (typeof value === "string" && /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value))
      .join(","),
  );
  return [header, ...body].join("\n");
}
