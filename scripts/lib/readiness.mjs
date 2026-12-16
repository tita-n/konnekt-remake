import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Static readiness checks shared by `npm run readiness` and its tests.
 *
 * These are file and wiring checks only. Nothing here proves a service exists
 * or that a secret is valid; those rows are MANUAL by design.
 */

const REQUIRED_DOCS = [
  ["docs/PRODUCTION.md", "production setup, approval controls and scheduler"],
  ["docs/BACKUPS.md", "backup and restore runbook"],
  ["docs/OBSERVABILITY.md", "Sentry, health and log redaction"],
  ["docs/RUNBOOKS.md", "incident and recovery runbooks"],
  ["docs/RETENTION.md", "retention schedule"],
  ["docs/LEGAL-REVIEW.md", "lawyer checklist for the legal drafts"],
  ["docs/SCHEDULER.md", "both cron endpoints and headers"],
  ["docs/METRICS.md", "pilot metrics and capacity bands"],
];

const REQUIRED_WORKFLOWS = [
  [".github/workflows/deploy-production.yml", "manual production deploy"],
  [".github/workflows/backup-production.yml", "encrypted daily backup"],
  [".github/workflows/restore-drill.yml", "restore drill"],
  [".github/workflows/bootstrap-production.yml", "first tenant bootstrap"],
  [".github/workflows/weekly-metrics.yml", "weekly pilot report"],
];

const REQUIRED_CODE = [
  ["scripts/deploy-approval.mjs", "allowlisted approval gate"],
  ["scripts/lib/deploy-controls.mjs", "shared control reporting"],
  ["src/lib/domain/brakes.ts", "signup cap and kill switches"],
  ["src/lib/domain/policy.ts", "policy version comparison"],
  ["src/lib/services/policy.ts", "policy acceptance"],
  ["src/lib/production-profile.ts", "strict production environment profile"],
  ["content/legal/terms.md", "terms draft"],
  ["content/legal/privacy.md", "privacy draft"],
  ["content/legal/community-rules.md", "community rules draft"],
  ["src/app/api/security-txt/route.ts", "security contact"],
];

export const REQUIRED_SCRIPTS = [
  "readiness",
  "check:env",
  "check:recovery",
  "check:invariants",
  "test:security",
  "smoke:production",
  "metrics:weekly",
  "vapid:keys",
];

function row(id, status, detail) {
  return { id, status, detail };
}

export function staticReadinessChecks(root = process.cwd(), exists = existsSync) {
  const rows = [];
  const at = (file) => path.join(root, file);

  for (const [file, purpose] of REQUIRED_DOCS) {
    rows.push(row(`doc: ${file}`, exists(at(file)) ? "PASS" : "FAIL", purpose));
  }
  for (const [file, purpose] of REQUIRED_WORKFLOWS) {
    rows.push(row(`workflow: ${file}`, exists(at(file)) ? "PASS" : "FAIL", purpose));
  }
  for (const [file, purpose] of REQUIRED_CODE) {
    rows.push(row(`code: ${file}`, exists(at(file)) ? "PASS" : "FAIL", purpose));
  }

  let scripts = {};
  try {
    scripts = JSON.parse(readFileSync(at("package.json"), "utf8")).scripts ?? {};
  } catch {
    rows.push(row("package.json", "FAIL", "cannot be read"));
  }
  const missingScripts = REQUIRED_SCRIPTS.filter((name) => !scripts[name]);
  rows.push(
    row(
      "npm scripts",
      missingScripts.length === 0 ? "PASS" : "FAIL",
      missingScripts.length === 0 ? `${REQUIRED_SCRIPTS.length} operator commands wired` : `missing ${missingScripts.join(", ")}`,
    ),
  );

  // The security-critical behaviours that must be visible in source, not just docs.
  const invariants = [
    ["src/middleware.ts", "SENTRY_INGEST_HOST", "CSP names an exact Sentry host"],
    ["src/lib/production-profile.ts", "NOTIFICATION_DISPATCH_SECRET", "production profile requires the scheduler secret"],
    ["src/lib/production-profile.ts", "VAPID_PRIVATE_KEY", "production profile requires VAPID"],
    [".github/workflows/deploy-production.yml", "vars.DEPLOY_APPROVERS", "deploy runs the approval gate"],
    [".github/workflows/restore-drill.yml", "vars.DEPLOY_APPROVERS", "restore drill runs the approval gate"],
    [".github/workflows/deploy-production.yml", "npm run check:recovery", "deploy requires a recovery point"],
  ];
  for (const [file, needle, purpose] of invariants) {
    let contents = "";
    try {
      contents = readFileSync(at(file), "utf8");
    } catch {
      rows.push(row(`invariant: ${purpose}`, "FAIL", `${file} cannot be read`));
      continue;
    }
    rows.push(row(`invariant: ${purpose}`, contents.includes(needle) ? "PASS" : "FAIL", file));
  }

  return rows;
}

/**
 * Reads a vitest JSON report's test count without trusting it as a pass: a
 * report with failures still counts tests, so the caller must also check the
 * suite exit status (CI does).
 */
export function testReportCount(file, read = readFileSync) {
  try {
    const report = JSON.parse(read(file, "utf8"));
    const tests = (report.testResults ?? []).flatMap((entry) => entry.assertionResults ?? []);
    return { total: tests.length, failed: tests.filter((test) => test.status === "failed").length };
  } catch {
    return null;
  }
}
