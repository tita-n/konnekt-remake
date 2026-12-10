import type { Metadata } from "next";
import { platformDb } from "@/lib/db/platform";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

type Counts = { SENT: number; FAILED: number; PRUNED: number };

async function deliveryCounts(since: Date): Promise<Counts> {
  const rows = await platformDb.pushDelivery.groupBy({
    by: ["status"],
    where: { createdAt: { gte: since } },
    _count: { _all: true },
  });
  const counts: Counts = { SENT: 0, FAILED: 0, PRUNED: 0 };
  for (const row of rows) counts[row.status] = row._count._all;
  return counts;
}

/**
 * Delivery health only. No user id, endpoint, payload or title is shown here:
 * the free-tier operator needs to know whether push is working, not who got
 * what.
 */
export default async function PlatformNotificationsPage() {
  const now = Date.now();
  const [day, week, month, outbox] = await Promise.all([
    deliveryCounts(new Date(now - 24 * 60 * 60 * 1000)),
    deliveryCounts(new Date(now - 7 * 24 * 60 * 60 * 1000)),
    deliveryCounts(new Date(now - 30 * 24 * 60 * 60 * 1000)),
    platformDb.notificationOutbox.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);
  const queue = Object.fromEntries(outbox.map((row) => [row.status, row._count._all])) as Record<string, number>;

  const windows = [
    { label: "Last 24 hours", counts: day },
    { label: "Last 7 days", counts: week },
    { label: "Last 30 days", counts: month },
  ];

  return (
    <div className="px-4 py-6 md:px-8">
      <h1 className="text-h1 font-bold text-fg">Notifications</h1>
      <p className="mt-1 text-small text-fg-muted">
        Delivery counts across every university. No personal data is stored or shown here.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {windows.map((window) => (
          <section key={window.label} className="rounded-card border border-border bg-surface p-4">
            <h2 className="text-h3 text-fg">{window.label}</h2>
            <dl className="mt-3 space-y-2 text-small">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-fg-muted">Sent</dt>
                <dd className="font-semibold tabular-nums text-fg">{window.counts.SENT.toLocaleString()}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-fg-muted">Failed</dt>
                <dd className="font-semibold tabular-nums text-fg">{window.counts.FAILED.toLocaleString()}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-fg-muted">Pruned subscriptions</dt>
                <dd className="font-semibold tabular-nums text-fg">{window.counts.PRUNED.toLocaleString()}</dd>
              </div>
            </dl>
          </section>
        ))}
      </div>

      <section className="mt-4 rounded-card border border-border bg-surface p-4">
        <h2 className="text-h3 text-fg">Dispatcher queue</h2>
        <p className="mt-1 text-small text-fg-muted">
          Pending rows are picked up by the five-minute scheduler. Failed rows stay visible so a broken deployment is
          obvious.
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-small sm:grid-cols-4">
          {["PENDING", "PROCESSING", "DONE", "FAILED"].map((status) => (
            <div key={status} className="rounded-button border border-border px-3 py-2">
              <dt className="text-tiny uppercase tracking-wide text-fg-subtle">{status.toLowerCase()}</dt>
              <dd className="mt-1 text-h3 font-bold tabular-nums text-fg">{(queue[status] ?? 0).toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
