import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const fixtures = readFileSync(path.join(root, ".github/workflows/staging-qa-fixtures.yml"), "utf8");
const cleanup = readFileSync(path.join(root, ".github/workflows/staging-qa-cleanup.yml"), "utf8");

describe("staging QA workflows", () => {
  it("are manual, staging-only, confirmation-gated and reuse the human approval gate", () => {
    for (const workflow of [fixtures, cleanup]) {
      expect(workflow).toContain("workflow_dispatch:");
      expect(workflow).toContain("environment: staging");
      expect(workflow).toContain("if: github.event.inputs.environment == 'staging'");
      expect(workflow).toContain("DEPLOY_ENVIRONMENT: staging");
      expect(workflow).toContain("scripts/deploy-approval.mjs request");
      expect(workflow).toContain("scripts/deploy-approval.mjs wait");
      expect(workflow).toContain("--environment=staging");
      expect(workflow).toContain("DEPLOY_APPROVERS: ${{ vars.DEPLOY_APPROVERS }}");
      expect(workflow).not.toContain("--environment=production");
      expect(workflow).not.toContain("environment=production");
    }
    expect(fixtures).toContain("Type \"fixtures\" to confirm");
    expect(fixtures).toContain('if [ "$CONFIRM" != "fixtures" ]');
    expect(fixtures).toContain("--action=qa-fixtures");
    expect(cleanup).toContain("Type \"cleanup\" to confirm");
    expect(cleanup).toContain('if [ "$CONFIRM" != "cleanup" ]');
    expect(cleanup).toContain("--action=qa-cleanup");
  });

  it("passes only the documented staging secrets and never creates a platform admin", () => {
    expect(fixtures).toContain("STAGING_QA_PASSWORD: ${{ secrets.STAGING_QA_PASSWORD }}");
    expect(fixtures).toContain("STAGING_QA_TOTP_SECRET: ${{ secrets.STAGING_QA_TOTP_SECRET }}");
    expect(fixtures).toContain("EMAIL_REDIRECT_TO: ${{ secrets.EMAIL_REDIRECT_TO }}");
    expect(fixtures).toContain("npx tsx scripts/staging-qa-fixtures.ts");
    expect(cleanup).toContain("npx tsx scripts/staging-qa-cleanup.ts");
    expect(cleanup).not.toContain("STAGING_QA_PASSWORD");
    expect(cleanup).not.toContain("STAGING_QA_TOTP_SECRET");
    expect(fixtures).not.toContain("PLATFORM_ADMIN");
    expect(cleanup).not.toContain("PLATFORM_ADMIN");
  });
});
