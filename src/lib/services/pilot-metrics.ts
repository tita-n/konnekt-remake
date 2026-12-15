import "server-only";
// Platform metrics must read across campuses; the dashboard is platform-admin only.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { collectPilotMetrics } from "@/lib/pilot/metrics";
import { getEmailBudgetUsage } from "@/lib/email/budget";
import type { EmailBudgetUsage } from "@/lib/domain/email-budget";
import {
  CAPACITY_BAND_LABEL,
  CAPACITY_BAND_NOTE,
  capacityBand,
  capacityUsed,
  type PilotMetricRow,
} from "@/lib/domain/pilot-metrics";

export type { PilotMetricRow };

export interface PilotMetricsReport {
  rows: PilotMetricRow[];
  email: EmailBudgetUsage;
  totals: {
    verified: number;
    pending: number;
    newSignups: number;
    activeThisWeek: number;
    posts: number;
    comments: number;
    pendingReports: number;
    campusesAtWatch: number;
  };
  generatedAt: Date;
}

export async function getPilotMetricsReport(): Promise<PilotMetricsReport> {
  const [rows, email] = await Promise.all([collectPilotMetrics(platformDb), getEmailBudgetUsage()]);
  return {
    rows,
    email,
    totals: {
      verified: rows.reduce((sum, row) => sum + row.verified, 0),
      pending: rows.reduce((sum, row) => sum + row.pending, 0),
      newSignups: rows.reduce((sum, row) => sum + row.newSignups, 0),
      activeThisWeek: rows.reduce((sum, row) => sum + row.activeThisWeek, 0),
      posts: rows.reduce((sum, row) => sum + row.posts, 0),
      comments: rows.reduce((sum, row) => sum + row.comments, 0),
      pendingReports: rows.reduce((sum, row) => sum + row.pendingReports, 0),
      campusesAtWatch: rows.filter((row) => capacityBand(capacityUsed(row), row.cap) !== "comfortable").length,
    },
    generatedAt: new Date(),
  };
}

export function capacitySummary(used: number, cap: number) {
  const band = capacityBand(used, cap);
  return { band, label: CAPACITY_BAND_LABEL[band], note: CAPACITY_BAND_NOTE[band] };
}
