/**
 * A production deploy may target either an annotated/lightweight version tag
 * (v*) or an explicitly chosen commit SHA. In both cases the commit must
 * already be on main and have a successful CI run for that exact SHA.
 *
 * Prints the resolved SHA to GITHUB_OUTPUT. Never prints a token.
 *
 * Env: GITHUB_TOKEN, GITHUB_REPOSITORY, RELEASE_REF (tag or 40-char SHA).
 */
const token = process.env.GITHUB_TOKEN;
const repository = process.env.GITHUB_REPOSITORY;
const ref = (process.env.RELEASE_REF || "").trim();

if (!token || !repository) {
  console.error("verify-release-ref: GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
  process.exit(1);
}
if (!ref) {
  console.error("verify-release-ref: RELEASE_REF is required (a v* tag or a full commit SHA).");
  process.exit(1);
}

const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
};

async function api(path) {
  const response = await fetch(`https://api.github.com${path}`, { headers });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub API ${path} returned ${response.status}`);
  return response.json();
}

function fail(message) {
  console.error(`verify-release-ref: ${message}`);
  process.exit(1);
}

try {
  let sha;
  if (/^[0-9a-f]{40}$/i.test(ref)) {
    sha = ref.toLowerCase();
  } else if (/^v[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/.test(ref)) {
    const match = await api(`/repos/${repository}/git/ref/tags/${encodeURIComponent(ref)}`);
    if (!match?.object) fail(`tag ${ref} does not exist`);
    if (match.object.type === "tag") {
      const annotated = await api(`/repos/${repository}/git/tags/${match.object.sha}`);
      sha = annotated?.object?.sha;
      if (!sha || annotated.object.type !== "commit") fail(`tag ${ref} does not point at a commit`);
    } else {
      sha = match.object.sha;
    }
  } else {
    fail("RELEASE_REF must be a v* version tag or a full 40-character commit SHA.");
  }

  // The commit must be an ancestor of main. Comparing sha...main reports how
  // far main is ahead; a zero behind count and a non-negative ahead count means
  // sha is reachable from main.
  const compare = await api(`/repos/${repository}/compare/${sha}...main`);
  if (!compare || !["ahead", "identical"].includes(compare.status)) {
    fail("the chosen commit is not on main");
  }

  const runs = await api(`/repos/${repository}/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=20`);
  const successful = (runs?.workflow_runs ?? []).find(
    (run) => run.head_sha === sha && run.conclusion === "success" && run.event === "push" && run.head_branch === "main",
  );
  if (!successful) fail("CI has not succeeded on main for this commit");

  console.log(`Release ref verified: ${ref} -> ${sha} (CI run ${successful.id}).`);
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_OUTPUT, `sha=${sha}\n`);
  }
} catch (error) {
  console.error(`verify-release-ref failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
}
