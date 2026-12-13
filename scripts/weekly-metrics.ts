import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { collectPilotMetrics } from "../src/lib/pilot/metrics";
import { weeklyMetricsCsv, weeklyMetricsMarkdown } from "../src/lib/domain/pilot-metrics";

/**
 * Weekly pilot metrics: aggregated counts only, written as markdown and CSV.
 *
 * Read-only by construction: it calls findMany/count and nothing else. The
 * GitHub workflow runs it in the production environment on a schedule, keeps
 * the files as an artifact and puts the markdown in the job summary.
 *
 * Env: DATABASE_URL (required). Optional: METRICS_OUTPUT_DIR (default ci).
 */

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("weekly-metrics: DATABASE_URL is required.");
    process.exitCode = 1;
    return;
  }

  const outputDir = process.env.METRICS_OUTPUT_DIR?.trim() || "ci";
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const now = new Date();
    const rows = await collectPilotMetrics(prisma, { now });
    const markdown = weeklyMetricsMarkdown(rows, now);
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(path.join(outputDir, "weekly-metrics.md"), markdown, "utf8");
    writeFileSync(path.join(outputDir, "weekly-metrics.csv"), weeklyMetricsCsv(rows), "utf8");

    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) appendFileSync(summary, markdown);

    const verified = rows.reduce((sum, row) => sum + row.verified, 0);
    const signups = rows.reduce((sum, row) => sum + row.newSignups, 0);
    console.log(
      `weekly-metrics: ${rows.length} campus(es), ${verified} verified students, ${signups} signups in the last 7 days.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main();
