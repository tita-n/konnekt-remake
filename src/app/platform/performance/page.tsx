import Link from "next/link";
import type { Metadata } from "next";
import { Download, Gauge } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { getPerformanceReport } from "@/lib/services/performance";
import { Card } from "@/components/ui/display";
import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Performance" };

const RATING_CLASS = {
  good: "bg-success-soft text-success",
  "needs-improvement": "bg-warning-soft text-warning",
  poor: "bg-danger-soft text-danger",
  unknown: "bg-surface-2 text-fg-muted",
} as const;

function format(metric: string, value: number | null) {
  if (value === null) return "—";
  if (metric === "cls") return value.toFixed(3);
  return `${Math.round(value).toLocaleString()} ms`;
}

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  await requirePlatformAdmin();
  const params = await searchParams;
  const window = params.window === "7d" ? "7d" : "24h";
  const rows = await getPerformanceReport(window === "7d" ? 168 : 24);
  const total = rows.reduce((sum, row) => sum + row.samples, 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-small font-semibold text-accent-ink"><Gauge aria-hidden="true" className="size-4" /> Real-user monitoring</p>
          <h1 className="mt-0.5 text-h1 text-fg">How phones actually feel</h1>
          <p className="mt-1 max-w-2xl text-small text-fg-muted">
            Aggregates only: no user id, university name, IP, URL or free text is stored. Samples are about 25% of
            sessions, never in Data saver mode or offline.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/platform/performance?window=${window === "24h" ? "7d" : "24h"}`} className={buttonStyles({ variant: "secondary", size: "sm" })}>
            {window === "24h" ? "Show 7 days" : "Show 24 hours"}
          </Link>
          <a href={`/platform/performance/export?window=${window}`} className={buttonStyles({ variant: "primary", size: "sm" })}>
            <Download aria-hidden="true" className="size-4" /> Export
          </a>
        </div>
      </header>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-small text-fg-muted"><span className="font-semibold text-fg tabular-nums">{total.toLocaleString()}</span> samples in the last {window === "7d" ? "7 days" : "24 hours"}</p>
        <p className="text-[0.75rem] text-fg-subtle">Percentiles are estimated from fixed histogram buckets.</p>
      </Card>

      {rows.length === 0 ? (
        <Card className="px-4 py-12 text-center">
          <p className="text-small text-fg-muted">No real-user samples yet. The reporter sends a batch on page hide when the session is sampled.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {["ttfb", "fcp", "lcp", "inp", "cls", "tap_post", "tap_comment", "tap_react", "tap_rsvp", "tap_tab"].map((metric) => {
            const metricRows = rows.filter((row) => row.metric === metric);
            if (metricRows.length === 0) return null;
            return (
              <Card key={metric}>
                <h2 className="border-b border-border px-4 py-3 text-h3 text-fg">{metricRows[0]?.metricLabel ?? metric}</h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[38rem] text-left text-small">
                    <thead className="text-[0.6875rem] uppercase tracking-wide text-fg-subtle">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Route template</th>
                        <th className="px-3 py-2 font-semibold">Connection</th>
                        <th className="px-3 py-2 text-right font-semibold">Samples</th>
                        <th className="px-3 py-2 text-right font-semibold">p50</th>
                        <th className="px-3 py-2 text-right font-semibold">p75</th>
                        <th className="px-3 py-2 text-right font-semibold">p95</th>
                        <th className="px-4 py-2 font-semibold">Rating</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {metricRows.map((row) => (
                        <tr key={`${row.routeTemplate}-${row.connectionClass}`}>
                          <td className="px-4 py-2 font-mono text-[0.75rem] text-fg">{row.routeTemplate}</td>
                          <td className="px-3 py-2 text-fg-muted">{row.connectionClass}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-fg-muted">{row.samples.toLocaleString()}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-fg">{format(row.metric, row.p50)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-fg">{format(row.metric, row.p75)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-fg">{format(row.metric, row.p95)}</td>
                          <td className="px-4 py-2">
                            <span className={cn("inline-flex rounded-chip px-2 py-0.5 text-[0.6875rem] font-semibold", RATING_CLASS[row.rating])}>
                              {row.rating === "needs-improvement" ? "needs work" : row.rating}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
