/**
 * The public health payload is intentionally minimal: a status and a build id.
 * No dependency versions, table names, migration names, hostnames or service
 * provider details ever leave this route.
 */
export interface PublicHealth {
  status: "ok" | "unavailable";
  buildId: string;
}

export function buildId(env: Record<string, string | undefined> = process.env): string {
  const raw = env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || env.APP_RELEASE || "development";
  return raw.slice(0, 12);
}

export function publicHealthPayload(databaseReachable: boolean, env: Record<string, string | undefined> = process.env): PublicHealth {
  return {
    status: databaseReachable ? "ok" : "unavailable",
    buildId: buildId(env),
  };
}
