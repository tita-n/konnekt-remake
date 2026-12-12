/**
 * Production deploys require a recent, successful independent backup. This
 * asks the GitHub API for the newest successful run of the backup workflow and
 * refuses when it is missing or older than the allowed window.
 *
 * Env: GITHUB_TOKEN, GITHUB_REPOSITORY (owner/repo), BACKUP_WORKFLOW (default
 * "Backup"), RECOVERY_MAX_AGE_HOURS (default 26).
 */
const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const workflow = process.env.BACKUP_WORKFLOW || "Backup";
const maxAgeHours = Number(process.env.RECOVERY_MAX_AGE_HOURS || "26");

if (!token || !repository) {
  console.error("check-recovery-point: GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  process.exit(1);
}
if (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0) {
  console.error("check-recovery-point: RECOVERY_MAX_AGE_HOURS must be a positive number.");
  process.exit(1);
}

async function api(path) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${path} returned ${response.status}`);
  }
  return response.json();
}

try {
  const runs = await api(
    `/repos/${repository}/actions/workflows/${encodeURIComponent(workflow)}/runs?status=success&per_page=1`,
  );
  const latest = runs?.workflow_runs?.[0];
  if (!latest) {
    console.error(`No successful "${workflow}" run exists. A recovery point is required before production deploy.`);
    process.exit(1);
  }
  const completedAt = new Date(latest.updated_at || latest.created_at);
  const ageHours = (Date.now() - completedAt.getTime()) / 3_600_000;
  if (!Number.isFinite(ageHours) || ageHours > maxAgeHours) {
    console.error(
      `The newest successful "${workflow}" run is ${ageHours.toFixed(1)} hours old; the limit is ${maxAgeHours} hours.`,
    );
    process.exit(1);
  }
  console.log(
    `Recovery point verified: "${workflow}" run ${latest.id} succeeded ${ageHours.toFixed(1)} hours ago (limit ${maxAgeHours}h).`,
  );
} catch (error) {
  console.error(`check-recovery-point failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
}
