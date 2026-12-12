import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildId, publicHealthPayload } from "@/lib/observability/public-health";
import { loggableError, redactedLogLine } from "@/lib/observability/log-redaction";

describe("public health payload", () => {
  it("returns only status and a build id", () => {
    const payload = publicHealthPayload(true, { VERCEL_GIT_COMMIT_SHA: "abcdef0123456789" });
    expect(Object.keys(payload).sort()).toEqual(["buildId", "status"]);
    expect(payload.status).toBe("ok");
    expect(payload.buildId).toBe("abcdef012345");
    expect(publicHealthPayload(false, {}).status).toBe("unavailable");
    expect(buildId({ APP_RELEASE: "release-1" })).toBe("release-1");
  });

  it("never exposes versions, migrations or table names in the route source", () => {
    const source = readFileSync(path.join(process.cwd(), "src/app/api/health/public/route.ts"), "utf8");
    expect(source).not.toContain("expectedMigration");
    expect(source).not.toContain("schemaReady");
    expect(source).not.toContain("appliedMigration");
    expect(source).not.toContain("adapterStatus");
    expect(source).not.toContain("to_regclass");
  });
});

describe("log redaction", () => {
  it("keeps the error name and a safe code only", () => {
    const error = Object.assign(new Error("body: my private message to Aisha"), { code: "P2002" });
    expect(loggableError(error)).toEqual({ name: "Error", code: "P2002" });
    expect(redactedLogLine("[signup]", error)).toBe("[signup]: Error (P2002)");
    expect(redactedLogLine("[signup]", error)).not.toContain("private message");
  });

  it("rejects an unsafe code and never logs a string message", () => {
    const error = Object.assign(new Error("email chinedu@example.com"), { code: "bad code with spaces" });
    expect(loggableError(error)).toEqual({ name: "Error" });
    expect(loggableError("raw string with chinedu@example.com")).toEqual({ name: "Error" });
    expect(loggableError(null)).toEqual({ name: "UnknownError" });
  });

  it("uses the redactor on every service error path", () => {
    for (const file of ["platform.ts", "verification.ts", "signup.ts"]) {
      const source = readFileSync(path.join(process.cwd(), "src/lib/services", file), "utf8");
      expect(source).toContain("redactedLogLine");
      const errorLogs = source.split("\n").filter((line) => line.includes("console.error"));
      expect(errorLogs.length).toBeGreaterThan(0);
      for (const line of errorLogs) expect(line).toContain("redactedLogLine");
    }
  });
});
