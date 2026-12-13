/**
 * Deployment approval helpers.
 *
 * GitHub environment "required reviewers" are a paid-plan feature for private
 * repositories. These helpers make the same guarantee available without them:
 * an allowlist of GitHub accounts, a one-time code in an issue, and a wait for
 * an approve comment from one of those accounts. They are pure functions so
 * the workflows and the readiness check share one implementation.
 */

export const DEFAULT_APPROVAL_WINDOW_MINUTES = 30;
export const LOG_MARKER = "<!-- deploy-log -->";

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/;

/**
 * Repository variable `DEPLOY_APPROVERS`, a comma or newline separated list of
 * GitHub logins. Returns the normalised allowlist and anything unusable.
 */
export function parseApprovers(value) {
  const seen = new Set();
  const approvers = [];
  const invalid = [];
  for (const raw of String(value ?? "").split(/[,\n]+/)) {
    const entry = raw.trim().replace(/^@/, "").toLowerCase();
    if (!entry) continue;
    if (!LOGIN.test(entry)) {
      invalid.push(raw.trim());
      continue;
    }
    if (seen.has(entry)) continue;
    seen.add(entry);
    approvers.push(entry);
  }
  return { approvers, invalid };
}

/** True when `login` is on the allowlist. Comparisons are case-insensitive. */
export function isApprover(login, approvers) {
  if (!login) return false;
  const normalised = String(login).toLowerCase();
  return approvers.some((entry) => entry.toLowerCase() === normalised);
}

/**
 * Finds the first approve comment: authored by an allowed account, created at
 * or after the issue was opened, and containing the one-time code. GitHub
 * returns comments oldest first, so the first match is the earliest approval.
 */
export function findApproval(comments, { code, approvers, since }) {
  if (!code) return null;
  const from = since ? new Date(since).getTime() : 0;
  for (const comment of comments ?? []) {
    const login = comment?.user?.login;
    if (!isApprover(login, approvers)) continue;
    if (!String(comment?.body ?? "").includes(code)) continue;
    if (new Date(comment?.created_at ?? 0).getTime() < from) continue;
    return {
      approver: String(login).toLowerCase(),
      approvedAt: comment.created_at,
      commentUrl: comment.html_url ?? null,
    };
  }
  return null;
}

/**
 * Which deployment controls are active. `requiredReviewers` is true, false or
 * null when the API could not be read (needs repository administration).
 */
export function describeDeployControls({ approvers = [], requiredReviewers = null } = {}) {
  const allowlist = approvers.length > 0;
  return [
    {
      control: "typed confirmation",
      active: true,
      detail: 'the run refuses unless the confirmation field says "deploy production"',
    },
    {
      control: "release ref green on main",
      active: true,
      detail: "only a v* tag or a full commit SHA with a green CI run on main is accepted",
    },
    {
      control: "actor allowlist (DEPLOY_APPROVERS)",
      active: allowlist,
      detail: allowlist
        ? `${approvers.length} allowed account${approvers.length === 1 ? "" : "s"}`
        : "repository variable DEPLOY_APPROVERS is missing or empty; the gate fails closed",
    },
    {
      control: "in-workflow approval gate",
      active: allowlist,
      detail: allowlist
        ? "an issue with a one-time code must be approved by an allowed account within 30 minutes"
        : "inactive until the allowlist is set",
    },
    {
      control: "environment required reviewers",
      active: requiredReviewers === true,
      detail:
        requiredReviewers === true
          ? "GitHub pauses the job for a reviewer before it starts"
          : requiredReviewers === false
            ? "not configured; the in-workflow gate is the approval"
            : "unknown; reading this needs repository administration",
    },
    {
      control: "deploy log entry",
      active: true,
      detail: "the approval issue records actor, commit, version, approver and time",
    },
  ];
}

/** Human-readable table used by the readiness report and the job summary. */
export function formatDeployControls(controls) {
  const state = (active) => (active ? "ACTIVE" : "INACTIVE");
  const width = Math.max(...controls.map((entry) => entry.control.length));
  return controls
    .map((entry) => `${entry.control.padEnd(width)}  ${state(entry.active)}  ${entry.detail}`)
    .join("\n");
}
