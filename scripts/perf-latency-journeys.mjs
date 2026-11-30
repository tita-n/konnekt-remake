#!/usr/bin/env node
/**
 * Run the warm API journeys at 0/60/120/200 ms of injected Postgres latency.
 *
 * Requires a production build (`npm run build`) and the seeded local database.
 * For each step it starts a TCP proxy in front of Postgres, starts a separate
 * `next start` against that proxy, runs `perf-journeys.mjs`, then shuts the
 * server down. The Redis REST proxy is used too when UPSTASH_REDIS_REST_URL is
 * configured, so limiter traffic sees the same added latency.
 *
 * Usage: npm run perf:latency
 * Output: perf/latency.json and perf/latency-<n>ms.json
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, createWriteStream } from "node:fs";
import { startHttpLatencyProxy, startTcpLatencyProxy } from "./perf-latency-proxy.mjs";

const LATENCIES = (process.env.PERF_LATENCIES ?? "0,60,120,200")
  .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isInteger(value) && value >= 0);
const SECRET = process.env.PERF_TRACE_SECRET ?? "local-perf-trace-secret";
const ROOT = process.cwd();

function loadEnv() {
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(".env");
    } catch {
      /* .env is optional for CI-style runs */
    }
  }
}

function databaseUrlThrough(databaseUrl, port) {
  const url = new URL(databaseUrl);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  return url.toString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth(base, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(5_000) });
      if (response.ok) return;
    } catch {
      /* server is still compiling or connecting */
    }
    await sleep(500);
  }
  throw new Error(`server did not become healthy at ${base}`);
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}\n${stderr.slice(-2000)}`));
    });
  });
}

async function stop(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  const exited = new Promise((resolve) => child.once("exit", resolve));
  await Promise.race([exited, sleep(5_000)]);
  if (child.exitCode === null) {
    child.kill("SIGKILL");
    await exited;
  }
}

async function main() {
  loadEnv();
  if (!existsSync(".next/BUILD_ID")) throw new Error("No production build. Run `npm run build` first.");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const db = new URL(databaseUrl);
  const dbTarget = { targetHost: db.hostname, targetPort: Number(db.port || 5432) };
  mkdirSync("perf", { recursive: true });

  const runs = [];
  for (const [index, latency] of LATENCIES.entries()) {
    const label = `${latency}ms`;
    console.log(`\n=== Postgres + ${label} ===`);
    const dbProxy = await startTcpLatencyProxy({ ...dbTarget, latencyMs: latency });
    let redisProxy = null;
    const env = {
      ...process.env,
      DATABASE_URL: databaseUrlThrough(databaseUrl, dbProxy.port),
      PERF_TRACE_SECRET: SECRET,
      PORT: String(3210 + index),
    };
    if (process.env.UPSTASH_REDIS_REST_URL) {
      redisProxy = await startHttpLatencyProxy({
        target: process.env.UPSTASH_REDIS_REST_URL,
        latencyMs: latency,
      });
      env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${redisProxy.port}`;
    }

    const base = `http://127.0.0.1:${env.PORT}`;
    const appLog = createWriteStream(`perf/latency-${label}-app.log`, { flags: "w" });
    const app = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", env.PORT], {
      cwd: ROOT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    app.stdout.pipe(appLog);
    app.stderr.pipe(appLog);

    try {
      await waitForHealth(base);
      const outFile = `perf/latency-${label}.json`;
      await run(
        "node",
        ["--env-file=.env", "scripts/perf-journeys.mjs"],
        { ...process.env, BASE_URL: base, DATABASE_URL: databaseUrl, PERF_TRACE_SECRET: SECRET, PERF_OUT: outFile },
      );
      runs.push({ latencyMs: latency, redisProxied: Boolean(redisProxy), ...JSON.parse(readFileSync(outFile, "utf8")) });
    } finally {
      await stop(app);
      await dbProxy.close();
      if (redisProxy) await redisProxy.close();
      appLog.end();
    }
  }

  writeFileSync("perf/latency.json", JSON.stringify({ measuredAt: new Date().toISOString(), runs }, null, 2));
  console.log("\n| Journey | " + LATENCIES.map((latency) => `${latency} ms`).join(" | ") + " |");
  console.log("| --- | " + LATENCIES.map(() => "---").join(" | ") + " |");
  const names = runs[0]?.results.map((row) => row.name) ?? [];
  for (const name of names) {
    const cells = runs.map((run) => {
      const row = run.results.find((entry) => entry.name === name);
      if (!row) return "—";
      return `${row.ttfbMs} ms / ${row.dbQueries}q d${row.dbDepth} r${row.dbRounds}${row.redisCommands ? ` / ${row.redisCommands}c d${row.redisDepth} r${row.redisRounds}` : ""}`;
    });
    console.log(`| ${name} | ${cells.join(" | ")} |`);
  }
  console.log("\nWrote perf/latency.json");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
