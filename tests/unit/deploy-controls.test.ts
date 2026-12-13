import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPROVAL_WINDOW_MINUTES,
  describeDeployControls,
  findApproval,
  isApprover,
  parseApprovers,
} from "../../scripts/lib/deploy-controls.mjs";

describe("DEPLOY_APPROVERS parsing", () => {
  it("normalises logins and drops duplicates", () => {
    expect(parseApprovers("@Alice, bob\nALICE")).toEqual({ approvers: ["alice", "bob"], invalid: [] });
  });

  it("reports unusable entries instead of accepting them", () => {
    expect(parseApprovers("alice, not a login!, -bad")).toEqual({
      approvers: ["alice"],
      invalid: ["not a login!", "-bad"],
    });
  });

  it("treats an empty variable as no approvers, never as everyone", () => {
    expect(parseApprovers(undefined)).toEqual({ approvers: [], invalid: [] });
    expect(parseApprovers("  , ")).toEqual({ approvers: [], invalid: [] });
  });

  it("matches logins case-insensitively", () => {
    expect(isApprover("Alice", ["alice"])).toBe(true);
    expect(isApprover("mallory", ["alice"])).toBe(false);
    expect(isApprover(undefined, ["alice"])).toBe(false);
  });
});

describe("approve comment matching", () => {
  const comments = [
    {
      user: { login: "mallory" },
      body: "APPROVE ABCD1234",
      created_at: "2026-12-12T10:00:00Z",
      html_url: "https://github.com/o/r/issues/1#c1",
    },
    {
      user: { login: "Alice" },
      body: "no code here",
      created_at: "2026-12-12T10:01:00Z",
    },
    {
      user: { login: "Alice" },
      body: "APPROVE ABCD1234",
      created_at: "2026-12-12T10:02:00Z",
      html_url: "https://github.com/o/r/issues/1#c3",
    },
  ];

  it("accepts only an allowlisted account with the one-time code", () => {
    expect(
      findApproval(comments, {
        code: "ABCD1234",
        approvers: ["alice"],
        since: "2026-12-12T09:59:00Z",
      }),
    ).toMatchObject({ approver: "alice", approvedAt: "2026-12-12T10:02:00Z" });
  });

  it("ignores comments that predate the request", () => {
    expect(
      findApproval(comments, {
        code: "ABCD1234",
        approvers: ["alice"],
        since: "2026-12-12T10:05:00Z",
      }),
    ).toBeNull();
  });

  it("does not accept a partial or different code", () => {
    expect(findApproval(comments, { code: "abcd", approvers: ["alice"] })).toBeNull();
    expect(findApproval(comments, { code: "", approvers: ["alice"] })).toBeNull();
  });
});

describe("control reporting", () => {
  it("marks the in-workflow gate inactive without an allowlist", () => {
    const controls = describeDeployControls({ approvers: [] });
    const gate = controls.find((entry) => entry.control === "in-workflow approval gate");
    expect(gate?.active).toBe(false);
    expect(controls.find((entry) => entry.control === "typed confirmation")?.active).toBe(true);
  });

  it("reports required reviewers as unknown when the API cannot be read", () => {
    const controls = describeDeployControls({ approvers: ["alice"], requiredReviewers: null });
    const reviewers = controls.find((entry) => entry.control === "environment required reviewers");
    expect(reviewers?.active).toBe(false);
    expect(reviewers?.detail).toContain("unknown");
  });

  it("documents a 30-minute window", () => {
    expect(DEFAULT_APPROVAL_WINDOW_MINUTES).toBe(30);
  });
});
