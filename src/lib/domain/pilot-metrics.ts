/**
 * Pilot capacity and weekly health signals.
 *
 * Pure functions only: the dashboard, the admin card and the weekly report all
 * format the same numbers, and none of them can drift from the others.
 */

export type CapacityBand = "comfortable" | "watch" | "tight" | "full";

/** Bands are deliberately coarse. A pilot should act at "watch", not at "full". */
export function capacityBand(used: number, cap: number): CapacityBand {
  if (!Number.isFinite(cap) || cap <= 0) return "full";
  const ratio = used / cap;
  if (ratio >= 1) return "full";
  if (ratio >= 0.9) return "tight";
  if (ratio >= 0.75) return "watch";
  return "comfortable";
}

export const CAPACITY_BAND_LABEL: Record<CapacityBand, string> = {
  comfortable: "Comfortable",
  watch: "Watch",
  tight: "Tight",
  full: "Full",
};

export const CAPACITY_BAND_NOTE: Record<CapacityBand, string> = {
  comfortable: "There is room to invite the whole department.",
  watch: "Three quarters of the places are used. Plan the next cohort or a higher cap.",
  tight: "Nine in ten places are used. New sign-ups will waitlist soon.",
  full: "The cap is reached. New sign-ups join the waitlist; existing students are unaffected.",
};

export function percent(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

/** A rate as a percentage, or null when the denominator is zero. */
export function rate(numerator: number, denominator: number): number | null {
  return percent(numerator, denominator);
}

export interface PilotMetricRow {
  university: string;
  shortName: string;
  cap: number;
  dailyCap: number;
  signupsToday: number;
  verified: number;
  pending: number;
  newSignups: number;
  verifiedThisWeek: number;
  activeThisWeek: number;
  posts: number;
  comments: number;
  pendingReports: number;
}

export function capacityUsed(row: Pick<PilotMetricRow, "verified" | "pending">): number {
  return row.verified + row.pending;
}

function cell(value: string | number | null): string {
  if (value === null) return "—";
  const text = String(value);
  return /[|,\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * The weekly report is aggregated counts only. It never includes a name, email,
 * matric number or post body, so it can be pasted into a review meeting.
 */
export function weeklyMetricsMarkdown(rows: PilotMetricRow[], generatedAt: Date): string {
  const lines = [
    `# Weekly pilot metrics — ${generatedAt.toISOString().slice(0, 10)}`,
    "",
    "Aggregated counts for the last 7 days. No names, emails, matric numbers or post content.",
    "",
    "| Campus | Verified | Pending | Cap | Used | Band | New signups | Verified 7d | Active 7d | Posts 7d | Comments 7d | Open reports |",
    "| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const row of rows) {
    const used = capacityUsed(row);
    lines.push(
      `| ${[
        cell(row.shortName || row.university),
        row.verified,
        row.pending,
        row.cap,
        used,
        CAPACITY_BAND_LABEL[capacityBand(used, row.cap)],
        row.newSignups,
        row.verifiedThisWeek,
        row.activeThisWeek,
        row.posts,
        row.comments,
        row.pendingReports,
      ].join(" | ")} |`,
    );
  }
  if (rows.length === 0) lines.push("| No active campuses | | | | | | | | | | | |");
  lines.push(
    "",
    "**How to read it.** Active 7d is anyone with a session touch in the week. Verified 7d is approvals completed, not signups. A campus at Watch or Tight needs a capacity decision before the next invite wave.",
    "",
  );
  return lines.join("\n");
}

export function weeklyMetricsCsv(rows: PilotMetricRow[]): string {
  const header = "campus,verified,pending,cap,used,band,new_signups_7d,verified_7d,active_7d,posts_7d,comments_7d,open_reports";
  const body = rows.map((row) => {
    const used = capacityUsed(row);
    return [
      row.shortName || row.university,
      row.verified,
      row.pending,
      row.cap,
      used,
      capacityBand(used, row.cap),
      row.newSignups,
      row.verifiedThisWeek,
      row.activeThisWeek,
      row.posts,
      row.comments,
      row.pendingReports,
    ]
      .map((value) => cell(value))
      .join(",");
  });
  return [header, ...body].join("\n");
}
