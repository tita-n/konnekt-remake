import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("authority matrix inventory", () => {
  it("registers every sensitive handler and keeps the generated document current", () => {
    const result = spawnSync(process.execPath, ["scripts/authority-matrix.mjs", "--check"], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(`${result.stdout ?? ""}${result.stderr ?? ""}`).toBeTruthy();
    expect(result.status, `${result.stdout ?? ""}${result.stderr ?? ""}`).toBe(0);
  });
});
