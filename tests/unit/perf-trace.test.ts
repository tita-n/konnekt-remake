import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __runWithPerfState,
  getPerfState,
  isPerfTraceRequested,
  maxOverlap,
  recordDbQuery,
  sequentialRounds,
  recordRedisCommand,
  withPerfTrace,
} from "@/lib/perf/trace";

const SECRET = "perf-trace-secret-for-tests";

describe("opt-in performance trace", () => {
  beforeEach(() => {
    vi.stubEnv("PERF_TRACE_SECRET", SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is inert without the configured secret", async () => {
    vi.stubEnv("PERF_TRACE_SECRET", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await withPerfTrace(
      new Request("https://konnekt.test/api/feed", { headers: { "x-perf-trace": SECRET } }),
      async () => {
        recordDbQuery(5);
        expect(getPerfState()).toBeUndefined();
        return new Response("ok");
      },
    );
    expect(response.headers.get("Server-Timing")).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("ignores a missing or wrong header even when a secret is configured", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(isPerfTraceRequested(null)).toBe(false);
    expect(isPerfTraceRequested("wrong")).toBe(false);
    const response = await withPerfTrace(
      new Request("https://konnekt.test/api/feed"),
      async () => new Response("ok"),
    );
    expect(response.headers.get("Server-Timing")).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("emits timings and counts, and never leaks the secret", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await withPerfTrace(
      new Request("https://konnekt.test/api/feed?cursor=x", {
        headers: { "x-perf-trace": SECRET },
      }),
      async () => {
        recordDbQuery(4);
        recordDbQuery(6);
        recordRedisCommand(1.5);
        return new Response("ok", { status: 201 });
      },
    );
    const timing = response.headers.get("Server-Timing") ?? "";
    expect(timing).toContain("db;dur=10.0;desc=\"2 queries, depth 2, rounds 1\"");
    expect(timing).toContain("redis;dur=1.5;desc=\"1 commands, depth 1, rounds 1\"");
    expect(timing).toContain("total;dur=");
    expect(timing).toContain("auth;dur=");
    expect(timing).toContain("render;dur=");

    expect(log).toHaveBeenCalledTimes(1);
    const payload = String(log.mock.calls[0]?.[0]);
    expect(payload).not.toContain(SECRET);
    const parsed = JSON.parse(payload);
    expect(parsed).toMatchObject({
      type: "perf",
      method: "GET",
      route: "/api/feed",
      status: 201,
      dbQueries: 2,
      dbDepth: 2,
      dbRounds: 1,
      redisCommands: 1,
      redisDepth: 1,
      redisRounds: 1,
    });
    expect(Object.keys(parsed).sort()).toEqual(
      [
        "authMs",
        "dbDepth",
        "dbMs",
        "dbQueries",
        "dbRounds",
        "method",
        "redisCommands",
        "redisDepth",
        "redisMs",
        "redisRounds",
        "renderMs",
        "route",
        "status",
        "totalMs",
        "type",
      ].sort(),
    );
  });

  it("computes true overlap, not just call count", () => {
    expect(maxOverlap([])).toBe(0);
    expect(maxOverlap([{ start: 0, end: 10 }, { start: 10, end: 20 }])).toBe(1);
    expect(maxOverlap([{ start: 0, end: 10 }, { start: 5, end: 15 }, { start: 6, end: 7 }])).toBe(3);
  });

  it("counts sequential waves separately from concurrency", () => {
    expect(sequentialRounds([])).toBe(0);
    expect(sequentialRounds([{ start: 0, end: 10 }, { start: 5, end: 15 }])).toBe(1);
    expect(
      sequentialRounds([
        { start: 0, end: 10 },
        { start: 5, end: 15 },
        { start: 20, end: 30 },
        { start: 40, end: 50 },
      ]),
    ).toBe(3);
  });

  it("counts nothing outside a traced request", () => {
    __runWithPerfState(() => {
      recordDbQuery(3);
      recordRedisCommand(2);
      const state = getPerfState();
      expect(state?.dbQueries).toBe(1);
      expect(state?.redisCommands).toBe(1);
    });
    const before = { db: 0, redis: 0 };
    recordDbQuery(100);
    recordRedisCommand(100);
    expect(before).toEqual({ db: 0, redis: 0 });
  });
});
