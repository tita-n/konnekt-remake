import type { Metadata } from "next";
import { Activity, Flag, LineChart, Mail, MessagesSquare, UserPlus, Users } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { capacitySummary, getPilotMetricsReport } from "@/lib/services/pilot-metrics";
import { capacityUsed, percent } from "@/lib/domain/pilot-metrics";
import { EMAIL_BUDGET_NOTE, emailBudgetBand } from "@/lib/domain/email-budget";
import { Card } from "@/components/ui/display";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pilot metrics" };

const BAND_CLASS = {
  comfortable: "bg-surface-2 text-fg-muted",
  watch: "bg-warning-soft text-warning",
  tight: "bg-warning-soft text-warning",
  full: "bg-danger-soft text-danger",
} as const;

function Stat({ label, value, hint, icon: Icon }: { label: string; value: number; hint: string; icon: typeof Users }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-11 items-center justify-center rounded-[10px] bg-accent-soft text-accent-soft-fg">
          <Icon aria-hidden="true" className="size-[18px]" />
        </span>
        <span className="text-[1.75rem] font-bold leading-none tabular-nums text-fg">{value.toLocaleString()}</span>
      </div>
      <p className="mt-3 text-small font-semibold text-fg">{label}</p>
      <p className="text-[0.75rem] text-fg-subtle">{hint}</p>
    </Card>
  );
}

export default async function PilotMetricsPage() {
  await requirePlatformAdmin();
  const report = await getPilotMetricsReport();
  const { totals, rows, email } = report;
  const emailWindows = [
    { key: "day" as const, label: `Today (${email.dayKey} UTC)`, ...email.daily },
    { key: "month" as const, label: `This month (${email.monthKey} UTC)`, ...email.monthly },
  ];

  return (
    <div className="space-y-5">
      <header>
        <p className="flex items-center gap-1.5 text-small font-semibold text-accent-ink">
          <LineChart aria-hidden="true" className="size-4" /> Pilot metrics
        </p>
        <h1 className="mt-0.5 text-h1 text-fg">The last seven days</h1>
        <p className="mt-1 max-w-2xl text-small text-fg-muted">
          Counts only, never a name, email, matric number or post. Capacity counts verified and pending students, the
          same way the signup cap does.
        </p>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Verified students" value={totals.verified} hint="All campuses" icon={Users} />
        <Stat label="New signups" value={totals.newSignups} hint="Last 7 days" icon={UserPlus} />
        <Stat label="Active students" value={totals.activeThisWeek} hint="Session touched in 7 days" icon={Activity} />
        <Stat label="Open reports" value={totals.pendingReports} hint="Waiting for a moderator" icon={Flag} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div>
            <h2 className="text-h3 text-fg">Email budget</h2>
            <p className="text-small text-fg-muted">
              Shared by every campus. Signup verification pauses when a window is spent; security mail still sends.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:grid-cols-2">
          {emailWindows.map((window) => {
            const band = emailBudgetBand(window.used, window.limit);
            const usedPercent = percent(window.used, window.limit) ?? 100;
            return (
              <div key={window.key}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-small font-semibold text-fg">{window.label}</p>
                  <p className="text-small font-bold tabular-nums text-fg">
                    {window.used.toLocaleString()}/{window.limit.toLocaleString()}
                  </p>
                </div>
                <div
                  className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={window.limit}
                  aria-valuenow={Math.min(window.used, window.limit)}
                  aria-label={`${window.label} email budget used`}
                >
                  <div
                    className={cn(
                      "h-full rounded-full",
                      band === "full" ? "bg-danger" : band === "comfortable" ? "bg-accent" : "bg-warning",
                    )}
                    style={{ width: `${Math.min(100, usedPercent)}%` }}
                  />
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-[0.75rem] text-fg-subtle">
                  <Mail aria-hidden="true" className="size-3.5" /> {EMAIL_BUDGET_NOTE[band]}
                </p>
              </div>
            );
          })}
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div>
            <h2 className="text-h3 text-fg">Campus capacity</h2>
            <p className="text-small text-fg-muted">
              {totals.campusesAtWatch === 0
                ? "Every campus is comfortable."
                : `${totals.campusesAtWatch} campus${totals.campusesAtWatch === 1 ? "" : "es"} at watch or beyond.`}
            </p>
          </div>
          <p className="text-[0.75rem] text-fg-subtle">Generated {report.generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] text-left text-small">
            <thead className="text-[0.6875rem] uppercase tracking-wide text-fg-subtle">
              <tr>
                <th className="px-4 py-2 font-semibold">Campus</th>
                <th className="px-3 py-2 text-right font-semibold">Verified</th>
                <th className="px-3 py-2 text-right font-semibold">Pending</th>
                <th className="px-3 py-2 text-right font-semibold">Cap</th>
                <th className="px-3 py-2 text-right font-semibold">Today</th>
                <th className="px-3 py-2 font-semibold">Capacity</th>
                <th className="px-3 py-2 text-right font-semibold">Signups 7d</th>
                <th className="px-3 py-2 text-right font-semibold">Approved 7d</th>
                <th className="px-3 py-2 text-right font-semibold">Active 7d</th>
                <th className="px-3 py-2 text-right font-semibold">Posts 7d</th>
                <th className="px-3 py-2 text-right font-semibold">Open reports</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => {
                const used = capacityUsed(row);
                const capacity = capacitySummary(used, row.cap);
                return (
                  <tr key={row.university}>
                    <td className="px-4 py-2.5">
                      <span className="block font-semibold text-fg">{row.shortName}</span>
                      <span className="block text-[0.75rem] text-fg-subtle">{row.university}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.verified}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.pending}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg-muted">{row.cap}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-[0.6875rem] font-bold",
                          row.signupsToday >= row.dailyCap ? BAND_CLASS.full : BAND_CLASS.comfortable,
                        )}
                        title={`Daily wave cap ${row.dailyCap}`}
                      >
                        {row.signupsToday}/{row.dailyCap}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[0.6875rem] font-bold", BAND_CLASS[capacity.band])}>
                        {capacity.label} · {used}/{row.cap}
                      </span>
                      <span className="mt-1 block max-w-[16rem] text-[0.75rem] text-fg-subtle">{capacity.note}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.newSignups}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.verifiedThisWeek}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.activeThisWeek}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.posts}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-fg">{row.pendingReports}</td>
                  </tr>
                );
              })}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-small text-fg-muted">
                    No campuses yet. Bootstrap one first.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="flex items-center gap-1.5 border-t border-border px-4 py-2.5 text-[0.75rem] text-fg-subtle">
          <MessagesSquare aria-hidden="true" className="size-3.5" /> {totals.comments.toLocaleString()} comments and{" "}
          {totals.posts.toLocaleString()} posts in the last 7 days.
        </p>
      </Card>
    </div>
  );
}
