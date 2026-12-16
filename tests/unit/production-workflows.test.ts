import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import { securityTxtExpiry } from "@/lib/site";

const root = process.cwd();
const deploy = readFileSync(path.join(root, ".github/workflows/deploy-production.yml"), "utf8");
const bootstrap = readFileSync(path.join(root, ".github/workflows/bootstrap-production.yml"), "utf8");
const stagingDeploy = readFileSync(path.join(root, ".github/workflows/deploy.yml"), "utf8");
const restoreDrill = readFileSync(path.join(root, ".github/workflows/restore-drill.yml"), "utf8");
const adminRecovery = readFileSync(path.join(root, ".github/workflows/admin-recovery.yml"), "utf8");
const vercel = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8"));
const middleware = readFileSync(path.join(root, "src/middleware.ts"), "utf8");

const ORIGINAL_APP_URL = process.env.APP_URL;
afterEach(() => {
  if (ORIGINAL_APP_URL === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = ORIGINAL_APP_URL;
});

describe("production deploy workflow", () => {
  it("is manual only and runs in the production environment", () => {
    expect(deploy).toContain("workflow_dispatch:");
    expect(deploy).not.toContain("workflow_run:");
    expect(deploy).not.toContain("push:");
    expect(deploy).toContain("environment: production");
    expect(deploy).toContain("deploy production");
  });

  it("requires a green main commit or version tag and a recovery point", () => {
    expect(deploy).toContain("scripts/verify-release-ref.mjs");
    expect(deploy).toContain("npm run check:recovery");
    expect(deploy.toLowerCase()).toContain("recovery");
    expect(deploy).toContain("npm run check:env -- production");
    expect(deploy).toContain("check-vercel-env.mjs --target=production");
  });

  it("validates, migrates, deploys and smokes in order, failing loudly", () => {
    const validate = deploy.indexOf("npm run check:env -- production");
    const migrate = deploy.indexOf("npx prisma migrate deploy");
    const push = deploy.indexOf("npx vercel deploy --prod");
    const smoke = deploy.indexOf("npm run smoke:production");
    expect(validate).toBeGreaterThan(-1);
    expect(validate).toBeLessThan(migrate);
    expect(migrate).toBeLessThan(push);
    expect(push).toBeLessThan(smoke);
    expect(deploy).not.toContain("continue-on-error");
    expect(deploy).not.toContain("--prebuilt");
    expect(deploy).not.toContain("npx vercel pull");
  });

  it("never points at the staging project and leaves the staging chain alone", () => {
    expect(deploy).toContain("PRODUCTION_VERCEL_PROJECT_ID");
    expect(deploy).not.toContain("secrets.VERCEL_PROJECT_ID");
    expect(stagingDeploy).toContain("group: deploy-staging");
    expect(stagingDeploy).not.toContain("deploy-production");
  });

  it("uses the unpooled production URL for migrations", () => {
    expect(deploy).toContain("DATABASE_URL: ${{ secrets.PRODUCTION_DIRECT_URL }}");
  });
});

describe("production bootstrap workflow", () => {
  it("is manual, production-only and explicit", () => {
    expect(bootstrap).toContain("workflow_dispatch:");
    expect(bootstrap).toContain("environment: production");
    expect(bootstrap).toContain("DEPLOY_ENVIRONMENT: production");
    expect(bootstrap).toContain("bootstrap production");
    expect(bootstrap).toContain("PRODUCTION_UNIVERSITY_JSON");
    expect(bootstrap).toContain("PRODUCTION_ACADEMIC_CSV");
    expect(bootstrap).toContain("scripts/production-bootstrap.ts");
  });

  it("never seeds demo data", () => {
    expect(bootstrap).not.toContain("db:seed");
    expect(bootstrap).not.toContain("prisma/seed");
    expect(bootstrap).not.toContain("ALLOW_DEMO_SEED");
    expect(bootstrap).not.toContain("KonnektDemo123");
  });

  it("migrates before creating the tenant", () => {
    expect(bootstrap.indexOf("npx prisma migrate deploy")).toBeLessThan(
      bootstrap.indexOf("scripts/production-bootstrap.ts"),
    );
  });
});

describe("elevated workflow approval gate", () => {
  it("opens an approval issue and waits for an allowlisted comment", () => {
    for (const workflow of [deploy, restoreDrill, adminRecovery]) {
      expect(workflow).toContain("scripts/deploy-approval.mjs request");
      expect(workflow).toContain("scripts/deploy-approval.mjs wait");
      expect(workflow).toContain("vars.DEPLOY_APPROVERS");
      expect(workflow).toContain('APPROVAL_WINDOW_MINUTES: "30"');
      expect(workflow).toContain("--deadline=");
    }
  });

  it("uses only the built-in token and scopes issue writes to the gate", () => {
    for (const workflow of [deploy, restoreDrill, adminRecovery]) {
      expect(workflow).toContain("issues: write");
      expect(workflow).not.toContain("pull_request_target");
    }
    expect(deploy).toContain("contents: read\n  actions: read");
    expect(restoreDrill).toContain("permissions:\n  contents: read\n");
    expect(adminRecovery).toContain("permissions:\n  contents: read\n");
  });

  it("runs every mutating job only after approval", () => {
    for (const workflow of [deploy, restoreDrill, adminRecovery]) {
      expect(workflow).toMatch(/needs: (approval|\[guard, approval\])/);
    }
    expect(deploy.indexOf("  approval:")).toBeLessThan(deploy.indexOf("  validate:"));
    expect(restoreDrill.indexOf("  approval:")).toBeLessThan(restoreDrill.indexOf("  drill:"));
    expect(adminRecovery.indexOf("  approval:")).toBeLessThan(adminRecovery.indexOf("  recover:"));
  });

  it("runs admin recovery in production with the same gate and a dry run", () => {
    expect(adminRecovery).toContain("environment: ${{ github.event.inputs.environment }}");
    expect(adminRecovery).toContain("github.event.inputs.environment == 'production'");
    expect(adminRecovery).toContain("DEPLOY_ENVIRONMENT: ${{ github.event.inputs.environment }}");
    expect(adminRecovery).toContain("ADMIN_RECOVERY_DRY_RUN: ${{ github.event.inputs.dry_run }}");
    expect(adminRecovery).toContain("--action=recovery");
    expect(adminRecovery).toContain("--environment=\"${{ github.event.inputs.environment }}\"");
    expect(adminRecovery).not.toContain("--environment=staging");
    expect(adminRecovery).not.toMatch(/echo.*\$\{\{ secrets\./);
    expect(adminRecovery).not.toMatch(/echo.*DATABASE_URL/);
  });

  it("records actor, commit, approver and time in the deploy log", () => {
    const script = readFileSync(path.join(root, "scripts/deploy-approval.mjs"), "utf8");
    expect(script).toContain("deploy-log");
    for (const field of ["requestedBy", "commit", "approvedBy", "approvedAt", "version"]) {
      expect(script).toContain(field);
    }
  });
});

describe("production hosts, headers and discovery", () => {
  it("does not pin a host-pinned www redirect in the repository", () => {
    // The canonical host is deployment configuration (APP_URL), not code. A
    // www redirect belongs at the DNS/CDN edge where the host is known.
    expect(vercel.redirects ?? []).toEqual([]);
  });

  it("lists exact Ably and Sentry hosts and never a wildcard", () => {
    for (const host of [
      "https://rest.ably.io",
      "wss://realtime.ably.io",
      "wss://a.ably-realtime.com",
      "wss://e.ably-realtime.com",
    ]) {
      expect(middleware).toContain(host);
    }
    expect(middleware).toContain("SENTRY_INGEST_HOST");
    expect(middleware).toContain("frame-ancestors 'none'");
    expect(middleware).not.toMatch(/connect-src[^"`]*\*/);
  });

  it("publishes a security.txt with a contact and an expiry", async () => {
    const previous = process.env.APP_URL;
    process.env.APP_URL = "https://campus.example";
    try {
      const { GET } = await import("@/app/api/security-txt/route");
      const contents = await GET().text();
      expect(contents).toMatch(/^Contact: mailto:/m);
      expect(contents).toMatch(/^Expires:/m);
      expect(contents).toContain("https://campus.example/.well-known/security.txt");
      expect(securityTxtExpiry(new Date("2026-12-16T00:00:00.000Z"))).toBe("2027-12-16T00:00:00.000Z");
    } finally {
      if (previous === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = previous;
    }
  });

  it("sets the security.txt expiry one year from the build so it never goes stale", async () => {
    const previous = process.env.APP_URL;
    process.env.APP_URL = "https://campus.example";
    try {
      const { GET } = await import("@/app/api/security-txt/route");
      const before = Date.now();
      const contents = await GET().text();
      const after = Date.now();
      const expires = /^Expires:\s*(.+)$/m.exec(contents)?.[1];
      expect(expires).toBeTruthy();
      const at = Date.parse(expires!);
      expect(Number.isFinite(at)).toBe(true);
      const oneYearMs = 365 * 24 * 60 * 60 * 1000;
      const slack = 24 * 60 * 60 * 1000;
      expect(at).toBeGreaterThanOrEqual(before + oneYearMs - slack);
      expect(at).toBeLessThanOrEqual(after + oneYearMs + slack);
    } finally {
      if (previous === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = previous;
    }
  });

  it("keeps app routes out of search results and allows only the landing page", () => {
    const rules = robots().rules;
    const rule = (Array.isArray(rules) ? rules[0] : rules)!;
    expect(rule.disallow).toBe("/");
    expect(rule.allow).toContain("/$");
  });

  it("binds the installed PWA to the production origin", () => {
    process.env.APP_URL = "https://getkonnekt.com";
    const result = manifest();
    expect(result.id).toBe("https://getkonnekt.com/");
    expect(result.start_url).toBe("https://getkonnekt.com/pulse");
    expect(result.scope).toBe("https://getkonnekt.com/");
    delete process.env.APP_URL;
    const local = manifest();
    expect(local.start_url).toBe("/pulse");
    expect(local.scope).toBe("/");
  });
});
