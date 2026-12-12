import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const backup = readFileSync(path.join(root, ".github/workflows/backup-production.yml"), "utf8");
const restore = readFileSync(path.join(root, ".github/workflows/restore-drill.yml"), "utf8");
const docs = readFileSync(path.join(root, "docs/BACKUPS.md"), "utf8");

describe("encrypted backup workflow", () => {
  it("runs daily and can be dispatched", () => {
    expect(backup).toContain("schedule:");
    expect(backup).toContain('cron: "17 2 * * *"');
    expect(backup).toContain("workflow_dispatch:");
    expect(backup).toContain("environment: production");
  });

  it("uses a read-only URL, age encryption and a private bucket", () => {
    expect(backup).toContain("PRODUCTION_BACKUP_DATABASE_URL");
    expect(backup).toContain("PRODUCTION_BACKUP_AGE_PUBLIC_KEY");
    expect(backup).toContain("age --encrypt");
    expect(backup).toContain("--no-owner --no-privileges");
    expect(backup).toContain("PRODUCTION_BACKUP_S3_BUCKET");
  });

  it("keeps 7 daily and 4 weekly and prunes the rest", () => {
    expect(backup).toContain("--daily-keep=7 --weekly-keep=4");
    expect(backup).toContain("aws s3 rm");
  });

  it("never uploads a dump as an artifact or prints the URL", () => {
    expect(backup).not.toContain("upload-artifact");
    expect(backup).not.toMatch(/echo\s+"?\$PGURL/);
    expect(backup).not.toMatch(/echo\s+.*PRODUCTION_BACKUP_DATABASE_URL/);
    expect(backup).toContain("--only-show-errors");
  });
});

describe("restore drill", () => {
  it("is manual, reviewed and uses a scratch database", () => {
    expect(restore).toContain("workflow_dispatch:");
    expect(restore).toContain("environment: restore-drill");
    expect(restore).toContain("PRODUCTION_RESTORE_DATABASE_URL");
    expect(restore).toContain("scripts/restore-drill.ts");
    expect(restore).toContain("Refusing an unexpected backup key");
  });

  it("never prints the age identity and uploads only the result", () => {
    expect(restore).not.toMatch(/echo[^\n]*\$AGE_IDENTITY/);
    expect(restore).toContain("printf '%s\\n' \"$AGE_IDENTITY\"");
    expect(restore).toContain("path: ci/restore-drill.json");
  });
});

describe("backup documentation", () => {
  it("records the verified Neon history window with a source", () => {
    expect(docs).toContain("6 hours");
    expect(docs).toContain("1 GB");
    expect(docs).toContain("neon.com/docs/introduction/plans");
    expect(docs).toContain("12 December 2026");
  });

  it("records free bucket limits and honest recovery objectives", () => {
    expect(docs).toContain("10 GB");
    expect(docs).toContain("developers.cloudflare.com/r2/pricing");
    expect(docs).toContain("24 hours");
    expect(docs).toContain("15–45 minutes");
  });

  it("ships restore drill, runbooks and the offline-key rule", () => {
    expect(existsSync(path.join(root, "docs/RUNBOOKS.md"))).toBe(true);
    expect(existsSync(path.join(root, "ci/restore-drill.json"))).toBe(true);
    expect(docs).toContain("private age key stays offline");
  });
});
