import { AsyncLocalStorage } from "node:async_hooks";
import { timingSafeEqual } from "node:crypto";

/**
 * Opt-in server timing.
 *
 * Nothing here runs unless the request carries `X-Perf-Trace` equal to the
 * `PERF_TRACE_SECRET` configured on the deployment. Without the secret the
 * header is ignored, no AsyncLocalStorage context is created, no database
 * counter is incremented beyond a cheap null check, and no timing response
 * header or log line is produced. The secret itself is never echoed, logged or
 * included in the trace.
 */
interface Interval {
  start: number;
  end: number;
}

export interface PerfState {
  startedAt: number;
  authMs: number | null;
  dbMs: number;
  dbQueries: number;
  dbIntervals: Interval[];
  redisMs: number;
  redisCommands: number;
  redisIntervals: Interval[];
}

const storage = new AsyncLocalStorage<PerfState>();

export function getPerfState(): PerfState | undefined {
  return storage.getStore();
}

export function recordDbQuery(durationMs: number, startedAtMs?: number): void {
  const state = storage.getStore();
  if (!state) return;
  const end = highResolutionNow();
  state.dbQueries += 1;
  state.dbMs += durationMs;
  state.dbIntervals.push({
    start: startedAtMs ?? end - durationMs,
    end,
  });
}

export function recordRedisCommand(durationMs: number, startedAtMs?: number): void {
  const state = storage.getStore();
  if (!state) return;
  const end = highResolutionNow();
  state.redisCommands += 1;
  state.redisMs += durationMs;
  state.redisIntervals.push({
    start: startedAtMs ?? end - durationMs,
    end,
  });
}

/**
 * Maximum number of calls that were in flight at once. Sequential awaits have
 * depth 1; only genuinely concurrent queries raise it. Intervals are grouped
 * from the same instrumentation that counts and times the calls.
 */
export function maxOverlap(intervals: readonly Interval[]): number {
  if (intervals.length === 0) return 0;
  const events = intervals.flatMap((interval) => [
    { at: interval.start, delta: 1 },
    { at: interval.end, delta: -1 },
  ]);
  // A query that ends exactly as another starts is sequential, not concurrent.
  events.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let depth = 0;
  let maximum = 0;
  for (const event of events) {
    depth += event.delta;
    if (depth > maximum) maximum = depth;
  }
  return maximum;
}

/**
 * Number of sequential waves. Queries that overlap (including through a
 * parallel `Promise.all`) belong to one wave; a query that starts only after
 * the previous wave has drained adds another. This is the round-trip count the
 * ≤3 budget refers to, not the raw query count.
 */
export function sequentialRounds(intervals: readonly Interval[]): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  let rounds = 0;
  let currentEnd = Number.NEGATIVE_INFINITY;
  for (const interval of sorted) {
    if (interval.start > currentEnd) {
      rounds += 1;
      currentEnd = interval.end;
    } else if (interval.end > currentEnd) {
      currentEnd = interval.end;
    }
  }
  return rounds;
}

/** Mark the end of authorisation so the trace can separate auth from render. */
export function markAuthComplete(): void {
  const state = storage.getStore();
  if (state && state.authMs === null) state.authMs = highResolutionNow() - state.startedAt;
}

function highResolutionNow(): number {
  return Number(process.hrtime.bigint()) / 1_000_000;
}

function secretMatches(header: string | null): boolean {
  const secret = process.env.PERF_TRACE_SECRET?.trim();
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isPerfTraceRequested(header: string | null): boolean {
  return secretMatches(header);
}

function metrics(state: PerfState, totalMs: number): string[] {
  const authMs = state.authMs ?? 0;
  const renderMs = Math.max(0, totalMs - authMs);
  return [
    `auth;dur=${authMs.toFixed(1)}`,
    `db;dur=${state.dbMs.toFixed(1)};desc="${state.dbQueries} queries, depth ${maxOverlap(state.dbIntervals)}, rounds ${sequentialRounds(state.dbIntervals)}"`,
    `redis;dur=${state.redisMs.toFixed(1)};desc="${state.redisCommands} commands, depth ${maxOverlap(state.redisIntervals)}, rounds ${sequentialRounds(state.redisIntervals)}"`,
    `render;dur=${renderMs.toFixed(1)}`,
    `total;dur=${totalMs.toFixed(1)}`,
  ];
}

/**
 * Wrap a route handler. `fn` must return a `Response`. When tracing is off the
 * handler runs exactly as before; when it is on the same response gains one
 * `Server-Timing` header and one structured log line.
 */
export async function withPerfTrace(
  request: Request,
  fn: () => Promise<Response>,
): Promise<Response> {
  const requested = isPerfTraceRequested(request.headers.get("x-perf-trace"));
  if (!requested) return fn();

  const state: PerfState = {
    startedAt: highResolutionNow(),
    authMs: null,
    dbMs: 0,
    dbQueries: 0,
    dbIntervals: [],
    redisMs: 0,
    redisCommands: 0,
    redisIntervals: [],
  };
  const response = await storage.run(state, fn);
  const totalMs = highResolutionNow() - state.startedAt;

  response.headers.set("Server-Timing", metrics(state, totalMs).join(", "));
  const url = new URL(request.url);
  console.log(
    JSON.stringify({
      type: "perf",
      method: request.method,
      route: url.pathname,
      status: response.status,
      authMs: Number((state.authMs ?? 0).toFixed(1)),
      dbMs: Number(state.dbMs.toFixed(1)),
      dbQueries: state.dbQueries,
      dbDepth: maxOverlap(state.dbIntervals),
      dbRounds: sequentialRounds(state.dbIntervals),
      redisMs: Number(state.redisMs.toFixed(1)),
      redisCommands: state.redisCommands,
      redisDepth: maxOverlap(state.redisIntervals),
      redisRounds: sequentialRounds(state.redisIntervals),
      renderMs: Number(Math.max(0, totalMs - (state.authMs ?? 0)).toFixed(1)),
      totalMs: Number(totalMs.toFixed(1)),
    }),
  );
  return response;
}

/** Test-only: run a callback inside a trace context without a request. */
export function __runWithPerfState<T>(fn: () => T): T {
  return storage.run(
    {
      startedAt: highResolutionNow(),
      authMs: null,
      dbMs: 0,
      dbQueries: 0,
      dbIntervals: [],
      redisMs: 0,
      redisCommands: 0,
      redisIntervals: [],
    },
    fn,
  );
}
