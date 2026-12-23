/**
 * Human approval gate for elevated workflows.
 *
 * GitHub's environment required reviewers are not available on every plan, so
 * the deploy and recovery workflows carry their own gate:
 *
 *   node scripts/deploy-approval.mjs request --environment production --ref v0.1.0 --commit <sha>
 *   node scripts/deploy-approval.mjs wait    --environment production --ref v0.1.0 --commit <sha> \
 *        --issue <n> --code <code> --deadline <epoch-ms>
 *
 * `request` opens an issue with the commit, the version and a one-time code.
 * `wait` polls the issue for up to the window (default 30 minutes) and accepts
 * only a comment that contains the code and is authored by an account in the
 * `DEPLOY_APPROVERS` repository variable. On success it appends a deploy-log
 * entry to the issue (actor, commit, version, approver and time) and writes the
 * approver to the step outputs. No third-party action is involved.
 *
 * Required env: GITHUB_TOKEN, GITHUB_REPOSITORY. The token needs `issues: write`
 * for this job and nothing else. Values are never printed.
 */
import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";

import {
  DEFAULT_APPROVAL_WINDOW_MINUTES,
  LOG_MARKER,
  describeDeployControls,
  findApproval,
  formatDeployControls,
  parseApprovers,
} from "./lib/deploy-controls.mjs";

const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const apiBase = process.env.GITHUB_API_URL || "https://api.github.com";
const runUrl =
  process.env.GITHUB_RUN_ID && process.env.GITHUB_SERVER_URL
    ? `${process.env.GITHUB_SERVER_URL}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : null;

const args = {};
for (const raw of process.argv.slice(3)) {
  const match = /^--([a-z-]+)=(.*)$/.exec(raw);
  if (!match) {
    console.error(`deploy-approval: unrecognised argument ${raw}`);
    process.exit(2);
  }
  args[match[1]] = match[2];
}

function fail(message) {
  console.error(`deploy-approval: ${message}`);
  process.exit(1);
}

function setOutput(key, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const delimiter = `EOF_${randomBytes(8).toString("hex")}`;
  appendFileSync(file, `${key}<<${delimiter}\n${value}\n${delimiter}\n`);
}

async function api(path, init = {}) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "konnekt-deploy-approval",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
    if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) {
      fail(`${init.method ?? "GET"} ${path} failed with ${response.status}: ${data?.message ?? "no message"}`);
    }
    return data;
  }
  return fail(`${init.method ?? "GET"} ${path} kept failing; giving up.`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requireContext() {
  if (!token || !repository) fail("GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
}

function actionLabel(action) {
  if (action === "recovery") return "recovery";
  if (action === "deploy") return "deploy";
  return action.replace(/[-_]+/g, " ").replace(/[^a-z0-9 ]/gi, "").trim() || "action";
}

function capitalise(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function allowlist() {
  const { approvers, invalid } = parseApprovers(process.env.DEPLOY_APPROVERS ?? "");
  if (invalid.length > 0) {
    fail(`DEPLOY_APPROVERS contains ${invalid.length} invalid GitHub login(s); the gate fails closed.`);
  }
  if (approvers.length === 0) {
    fail(
      "DEPLOY_APPROVERS is missing or empty. Set the repository variable to a comma separated list of GitHub logins that may approve elevated runs.",
    );
  }
  return approvers;
}

async function request() {
  requireContext();
  const approvers = allowlist();
  const environment = args.environment || "production";
  const action = args.action || (environment === "production" ? "deploy" : "recovery");
  const label = actionLabel(action);
  const ref = args.ref || "unknown";
  const commit = args.commit || "unknown";
  const windowMinutes = Number(process.env.APPROVAL_WINDOW_MINUTES || DEFAULT_APPROVAL_WINDOW_MINUTES);
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0) fail("APPROVAL_WINDOW_MINUTES must be positive.");
  const now = Date.now();
  const deadline = now + windowMinutes * 60_000;
  const code = randomBytes(4).toString("hex").toUpperCase();

  // Mask the code in the run log; the approver reads it from the issue.
  console.log(`::add-mask::${code}`);
  console.log(`Opening the ${environment} approval issue for ${ref} (${commit.slice(0, 12)}).`);

  const requestedBy = (process.env.GITHUB_ACTOR || "unknown").toLowerCase();
  const body = [
    `## Approval requested: ${label} to ${environment}`,
    "",
    "| field | value |",
    "| --- | --- |",
    `| environment | \`${environment}\` |`,
    `| action | \`${action}\` |`,
    `| version | \`${ref}\` |`,
    `| commit | \`${commit}\` |`,
    `| requested by | @${requestedBy} |`,
    ...(runUrl ? [`| workflow run | ${runUrl} |`] : []),
    `| window | ${windowMinutes} minutes, until ${new Date(deadline).toISOString()} |`,
    "",
    `One-time code: \`${code}\``,
    "",
    `To approve, comment on this issue with the code above. Only these GitHub accounts can approve: ${approvers
      .map((login) => `@${login}`)
      .join(", ")}.`,
    "",
    "Nothing is deployed or restored until an allowlisted account comments with the code inside the window. If the window expires, re-run the workflow for a new code.",
  ].join("\n");

  const issue = await api(`/repos/${repository}/issues`, {
    method: "POST",
    body: JSON.stringify({
      title: `[${label} approval] ${environment} ${ref} ${code}`,
      body,
    }),
  });

  setOutput("issue", String(issue.number));
  setOutput("code", code);
  setOutput("deadline", String(deadline));
  setOutput("requested_at", new Date(now).toISOString());
  console.log(`Approval issue #${issue.number} opened; waiting up to ${windowMinutes} minutes.`);
}

async function wait() {
  requireContext();
  const approvers = allowlist();
  const issue = args.issue;
  const code = args.code;
  const deadline = Number(args.deadline);
  const environment = args.environment || "production";
  const action = args.action || (environment === "production" ? "deploy" : "recovery");
  const label = actionLabel(action);
  const ref = args.ref || "unknown";
  const commit = args.commit || "unknown";
  if (!issue || !code || !Number.isFinite(deadline)) {
    fail("wait needs --issue, --code and --deadline (epoch milliseconds).");
  }

  const since = args["requested-at"] || new Date(0).toISOString();
  console.log(`Waiting for an approve comment on issue #${issue}.`);

  while (Date.now() < deadline) {
    const comments = await api(`/repos/${repository}/issues/${issue}/comments?per_page=100`);
    const approval = findApproval(comments, { code, approvers, since });
    if (approval) {
      console.log(`Approved by @${approval.approver}.`);
      const entry = {
        environment,
        action,
        version: ref,
        commit,
        requestedBy: (process.env.GITHUB_ACTOR || "unknown").toLowerCase(),
        approvedBy: approval.approver,
        approvedAt: approval.approvedAt,
        workflowRun: runUrl,
      };
      await api(`/repos/${repository}/issues/${issue}/comments`, {
        method: "POST",
        body: JSON.stringify({
          body: [
            LOG_MARKER,
            `### ${capitalise(label)} log entry`,
            "",
            "```json",
            JSON.stringify(entry),
            "```",
            "",
            `Approved by @${approval.approver} at ${approval.approvedAt}.`,
          ].join("\n"),
        }),
      });
      setOutput("approver", approval.approver);
      setOutput("approved_at", approval.approvedAt);
      const summary = process.env.GITHUB_STEP_SUMMARY;
      if (summary) {
        appendFileSync(
          summary,
          `### ${environment} approval\n\nApproved by @${approval.approver} at ${approval.approvedAt}.\n\nCommit \`${commit}\`, version \`${ref}\`.\n`,
        );
      }
      return;
    }
    await sleep(20_000);
  }

  const message = `No approve comment with the one-time code arrived within the window. Nothing was deployed or restored.`;
  await api(`/repos/${repository}/issues/${issue}/comments`, {
    method: "POST",
    body: JSON.stringify({ body: `${LOG_MARKER}\n${message}` }),
  }).catch(() => undefined);
  fail(`${message} Approval issue #${issue}.`);
}

async function status() {
  const { approvers, invalid } = parseApprovers(process.env.DEPLOY_APPROVERS ?? "");
  let requiredReviewers = null;
  if (token && repository) {
    try {
      const environments = await api(`/repos/${repository}/environments?per_page=100`);
      const match = (environments?.environments ?? []).find(
        (entry) => entry.name === (args.environment || "production"),
      );
      if (match) requiredReviewers = (match.protection_rules ?? []).some((rule) => rule.type === "required_reviewers");
    } catch {
      requiredReviewers = null;
    }
  }
  if (invalid.length > 0) {
    console.error(`deploy-approval: ignoring ${invalid.length} invalid DEPLOY_APPROVERS entr(ies).`);
  }
  console.log(formatDeployControls(describeDeployControls({ approvers, requiredReviewers })));
}

const command = process.argv[2];
const commands = { request, wait, status };
if (!commands[command]) {
  console.error("Usage: deploy-approval.mjs <request|wait|status> [--key=value ...]");
  process.exit(2);
}

await commands[command]();
