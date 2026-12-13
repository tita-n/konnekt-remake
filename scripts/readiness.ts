import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { productionProfileProblems } from "../src/lib/production-profile";
import { staticReadinessChecks, testReportCount } from "./lib/readiness.mjs";
import { describeDeployControls, formatDeployControls, parseApprovers } from "./lib/deploy-controls.mjs";

/**
 * Production readiness, in one command.
 *
 *   npm run readiness
 *
 * PASS   proven by a file, a workflow, a report or a configured value
 * FAIL   something required is missing or wired wrongly
 * MANUAL an account, secret, sign-off or external resource no local script can prove
 *
 * It never prints a secret value. Exit code is 1 when anything FAILs; MANUAL
 * rows do not fail the command because they are the owner's checklist.
 */

type Status = "PASS" | "FAIL" | "MANUAL";
interface Row {
  id: string;
  status: Status;
  detail: string;
}

const rows: Row[] = [];
const add = (id: string, status: Status, detail: string) => rows.push({ id, status, detail });

async function main() {
/* --------------------------------- Static --------------------------------- */

rows.push(...(staticReadinessChecks(process.cwd()) as Row[]));

/* ------------------------------- Environment ------------------------------- */

// A developer .env also has a DATABASE_URL and AUTH_SECRET. Only an https
// APP_URL (or an explicit production Sentry label) means someone intended to
// check production here; anything else is a shell we cannot judge.
const looksLikeProduction =
  (process.env.APP_URL ?? "").startsWith("https://") || process.env.SENTRY_ENVIRONMENT === "production";
const problems = productionProfileProblems(process.env, {
  requireProductionHost: true,
  expectedHost: process.env.PRODUCTION_EXPECTED_HOST || "getkonnekt.com",
});

if (problems.length === 0) {
  add("production environment", "PASS", "every required name is present and well-formed");
} else if (!looksLikeProduction) {
  add(
    "production environment",
    "MANUAL",
    "no production variables in this shell; run inside the GitHub production environment or with its env file",
  );
} else {
  add(
    "production environment",
    "FAIL",
    `${problems.length} problem(s): ${problems.map((problem) => problem.name).join(", ")}`,
  );
}

/* ---------------------------- Deployment controls --------------------------- */

const { approvers, invalid } = parseApprovers(process.env.DEPLOY_APPROVERS ?? "");
let requiredReviewers: boolean | null = null;
if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/environments?per_page=100`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
      },
    );
    if (response.ok) {
      const data = (await response.json()) as {
        environments?: Array<{ name: string; protection_rules?: Array<{ type: string }> }>;
      };
      const production = data.environments?.find((environment) => environment.name === "production");
      if (production) {
        requiredReviewers = (production.protection_rules ?? []).some((rule) => rule.type === "required_reviewers");
      }
    }
  } catch {
    requiredReviewers = null;
  }
}
for (const control of describeDeployControls({ approvers, requiredReviewers })) {
  add(
    `deploy control: ${control.control}`,
    control.active ? "PASS" : control.control.startsWith("environment") ? "MANUAL" : "FAIL",
    control.detail,
  );
}
if (invalid.length > 0) add("deploy control: allowlist entries", "FAIL", `${invalid.length} invalid login(s)`);

/* ------------------------------- Restore drill ----------------------------- */

const drillFile = path.join(process.cwd(), "ci", "restore-drill.json");
if (!existsSync(drillFile)) {
  add("restore drill", "MANUAL", "no ci/restore-drill.json; run Actions → Restore drill");
} else {
  try {
    const drill = JSON.parse(readFileSync(drillFile, "utf8")) as { passed?: boolean; checks?: unknown[] };
    add(
      "restore drill",
      drill.passed === true ? "PASS" : "FAIL",
      drill.passed === true ? "the last recorded drill passed every check" : "the last recorded drill did not pass",
    );
  } catch {
    add("restore drill", "FAIL", "ci/restore-drill.json is not valid JSON");
  }
}

/* ---------------------------------- Tests ---------------------------------- */

const unit = testReportCount(path.join(process.cwd(), "test-results", "unit.json"));
const integration = testReportCount(path.join(process.cwd(), "test-results", "integration.json"));
if (unit && integration) {
  const failed = unit.failed + integration.failed;
  add(
    "unit and integration suites",
    failed === 0 && unit.total > 0 && integration.total > 0 ? "PASS" : "FAIL",
    `${unit.total} unit, ${integration.total} integration, ${failed} failed`,
  );
} else {
  add("unit and integration suites", "MANUAL", "no test reports here; CI records them on every pull request");
}

/* ------------------------------ Legal sign-off ----------------------------- */

const signoff = path.join(process.cwd(), "docs", "legal-signoff.json");
if (!existsSync(signoff)) {
  add("legal sign-off", "MANUAL", "docs/legal-signoff.json is absent; a qualified lawyer must review the drafts");
} else {
  try {
    const record = JSON.parse(readFileSync(signoff, "utf8")) as { approvedBy?: string; approvedAt?: string };
    add(
      "legal sign-off",
      record.approvedBy && record.approvedAt ? "PASS" : "FAIL",
      record.approvedBy ? `approved by ${record.approvedBy} on ${record.approvedAt}` : "the record has no approver",
    );
  } catch {
    add("legal sign-off", "FAIL", "docs/legal-signoff.json is not valid JSON");
  }
}

/* -------------------------- External resources (manual) -------------------- */

for (const [id, detail] of [
  ["Vercel production project", "separate project, no Git deploys, Sensitive variables set"],
  ["Neon production project", "separate project with pooled and unpooled URLs"],
  ["Upstash, Cloudinary, Turnstile, Ably, Resend, Sentry", "separate production credentials"],
  ["Backup bucket and age keypair", "bucket reachable, private key offline, probe object written"],
  ["DNS", "apex, www redirect, Resend DKIM/SPF and DMARC active"],
  ["Uptime monitor", "external monitor on /api/health/public with alerting"],
  ["Schedule", "both cron endpoints called every 5 minutes with their own secrets"],
] as const) {
  add(id, "MANUAL", detail);
}

/* ---------------------------------- Output --------------------------------- */

const order: Record<Status, number> = { FAIL: 0, MANUAL: 1, PASS: 2 };
rows.sort((a, b) => order[a.status] - order[b.status]);
const width = Math.max(...rows.map((row) => row.id.length));
console.log(`Konnekt production readiness — ${new Date().toISOString()}\n`);
for (const row of rows) console.log(`${row.status.padEnd(6)}  ${row.id.padEnd(width)}  ${row.detail}`);
const counts = { PASS: 0, FAIL: 0, MANUAL: 0 } as Record<Status, number>;
for (const row of rows) counts[row.status] += 1;
console.log(`\n${counts.PASS} PASS, ${counts.FAIL} FAIL, ${counts.MANUAL} MANUAL`);
if (counts.FAIL > 0) {
  console.log("\nDeployment controls, for reference:\n");
  console.log(formatDeployControls(describeDeployControls({ approvers, requiredReviewers })));
  process.exitCode = 1;
}
}

void main();
