import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REQUIRED_SCRIPTS, staticReadinessChecks, testReportCount } from "../../scripts/lib/readiness.mjs";

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), "readiness-"));
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents, "utf8");
  }
  return root;
}

describe("readiness checks", () => {
  it("fails closed on an empty tree", () => {
    const rows = staticReadinessChecks(fixture({}));
    expect(rows.every((row) => row.status === "FAIL")).toBe(true);
    expect(rows.length).toBeGreaterThan(15);
  });

  it("passes when every documented control exists", () => {
    const files: Record<string, string> = {};
    for (const doc of [
      "docs/PRODUCTION.md",
      "docs/BACKUPS.md",
      "docs/OBSERVABILITY.md",
      "docs/RUNBOOKS.md",
      "docs/RETENTION.md",
      "docs/LEGAL-REVIEW.md",
      "docs/SCHEDULER.md",
      "docs/METRICS.md",
    ]) files[doc] = "# doc";
    for (const workflow of [
      ".github/workflows/deploy-production.yml",
      ".github/workflows/backup-production.yml",
      ".github/workflows/restore-drill.yml",
      ".github/workflows/bootstrap-production.yml",
      ".github/workflows/weekly-metrics.yml",
    ]) files[workflow] = "on: workflow_dispatch\n";
    for (const code of [
      "scripts/deploy-approval.mjs",
      "scripts/lib/deploy-controls.mjs",
      "src/lib/domain/brakes.ts",
      "src/lib/domain/policy.ts",
      "src/lib/services/policy.ts",
      "src/lib/production-profile.ts",
      "content/legal/terms.md",
      "content/legal/privacy.md",
      "content/legal/community-rules.md",
      "src/app/api/security-txt/route.ts",
    ]) files[code] = "";
    files[".github/workflows/deploy-production.yml"] = "vars.DEPLOY_APPROVERS\nnpm run check:recovery\n";
    files[".github/workflows/restore-drill.yml"] = "vars.DEPLOY_APPROVERS\n";
    files["src/middleware.ts"] = "SENTRY_INGEST_HOST";
    files["src/lib/production-profile.ts"] = "NOTIFICATION_DISPATCH_SECRET VAPID_PRIVATE_KEY";
    files["package.json"] = JSON.stringify({ scripts: Object.fromEntries(REQUIRED_SCRIPTS.map((name) => [name, "true"])) });

    const rows = staticReadinessChecks(fixture(files));
    const failed = rows.filter((row) => row.status === "FAIL");
    expect(failed).toEqual([]);
  });

  it("reads a vitest report without treating failures as passes", () => {
    const root = fixture({
      "unit.json": JSON.stringify({
        testResults: [
          { assertionResults: [{ status: "passed" }, { status: "failed" }] },
          { assertionResults: [{ status: "passed" }] },
        ],
      }),
    });
    expect(testReportCount(path.join(root, "unit.json"))).toEqual({ total: 3, failed: 1 });
    expect(testReportCount(path.join(root, "missing.json"))).toBeNull();
  });
});
