import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CAPACITY_BAND_NOTE,
  capacityBand,
  capacityUsed,
  percent,
  rate,
  weeklyMetricsCsv,
  weeklyMetricsMarkdown,
  type PilotMetricRow,
} from "@/lib/domain/pilot-metrics";

const row: PilotMetricRow = {
  university: "University of Lagos",
  shortName: "UNILAG",
  cap: 500,
  dailyCap: 40,
  signupsToday: 12,
  verified: 300,
  pending: 75,
  newSignups: 120,
  verifiedThisWeek: 40,
  activeThisWeek: 260,
  posts: 310,
  comments: 900,
  pendingReports: 2,
};

describe("capacity bands", () => {
  it("warns before the cap is reached", () => {
    expect(capacityBand(100, 500)).toBe("comfortable");
    expect(capacityBand(375, 500)).toBe("watch");
    expect(capacityBand(450, 500)).toBe("tight");
    expect(capacityBand(500, 500)).toBe("full");
    expect(capacityBand(620, 500)).toBe("full");
  });

  it("counts verified plus pending, exactly like the signup cap", () => {
    expect(capacityUsed(row)).toBe(375);
    expect(capacityBand(capacityUsed(row), row.cap)).toBe("watch");
  });

  it("treats a broken cap as full rather than open", () => {
    expect(capacityBand(1, 0)).toBe("full");
    expect(capacityBand(1, Number.NaN)).toBe("full");
  });

  it("has a plain explanation for every band", () => {
    for (const band of ["comfortable", "watch", "tight", "full"] as const) {
      expect(CAPACITY_BAND_NOTE[band].length).toBeGreaterThan(20);
    }
  });
});

describe("rates", () => {
  it("returns null instead of dividing by zero", () => {
    expect(rate(5, 0)).toBeNull();
    expect(percent(5, 0)).toBeNull();
  });

  it("rounds to a whole percentage", () => {
    expect(rate(1, 3)).toBe(33);
  });
});

describe("weekly report", () => {
  it("contains counts only, never a person", () => {
    const markdown = weeklyMetricsMarkdown([row], new Date("2026-12-14T06:17:00Z"));
    expect(markdown).toContain("# Weekly pilot metrics — 2026-12-14");
    expect(markdown).toContain("UNILAG");
    expect(markdown).toContain("Watch");
    expect(markdown).not.toContain("@");
    expect(markdown.split("\n").filter((line) => line.startsWith("| UNILAG"))).toHaveLength(1);
  });

  it("says so when no campus exists", () => {
    expect(weeklyMetricsMarkdown([], new Date("2026-12-14T06:17:00Z"))).toContain("No active campuses");
  });

  it("writes a CSV a spreadsheet can open", () => {
    const csv = weeklyMetricsCsv([row]);
    expect(csv.split("\n")).toHaveLength(2);
    expect(csv).toContain("UNILAG,300,75,500,375,watch");
  });

  it("runs weekly on a dedicated read-only workflow", () => {
    const workflow = readFileSync(path.join(process.cwd(), ".github/workflows/weekly-metrics.yml"), "utf8");
    expect(workflow).toContain("schedule:");
    expect(workflow).toContain("npm run metrics:weekly");
    expect(workflow).toContain("environment: production");
    expect(workflow).toContain("permissions:\n  contents: read");
    expect(workflow).not.toContain("contents: write");
    expect(workflow).toContain("weekly-pilot-metrics");
  });
});
