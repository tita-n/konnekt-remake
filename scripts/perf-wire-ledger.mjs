#!/usr/bin/env node
/**
 * Round-trip ledger at 0/60/120/200 ms.
 *
 * Starts one production server per latency behind the wire proxy, creates a
 * real database session, and records what actually crosses the socket: TCP
 * connections, startups/auth, replies (true round trips), transaction control,
 * SET/set_config, data statements and HTTP calls.
 *
 * Usage: npm run build && node scripts/perf-wire-ledger.mjs
 * Output: perf/wire-ledger.json and docs/PERFORMANCE-LEDGER.md
 */
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { startWireLatencyProxy } from "./perf-wire-proxy.mjs";

const LATENCIES = (process.env.PERF_LATENCIES ?? "0,60,120,200")
  .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isInteger(value) && value >= 0);
const ROOT = process.cwd();
const SECRET = process.env.PERF_TRACE_SECRET ?? "local-perf-trace-secret";

function loadEnv() {
  if (typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(".env");
    } catch {
      /* optional */
    }
  }
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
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

async function waitForHealth(base, timeoutMs = 90_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(5_000) });
      if (response.ok) return;
    } catch {
      /* still starting */
    }
    await sleep(500);
  }
  throw new Error(`server did not become healthy at ${base}`);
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

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function parseTiming(header) {
  const entries = [];
  let current = "";
  let quoted = false;
  for (const char of header ?? "") {
    if (char === '"') quoted = !quoted;
    if (char === "," && !quoted) {
      entries.push(current);
      current = "";
    } else current += char;
  }
  if (current.trim()) entries.push(current);
  const out = {};
  for (const entry of entries) {
    const [name, ...attrs] = entry.trim().split(";");
    const values = {};
    for (const attr of attrs) {
      const [key, ...rest] = attr.split("=");
      values[key] = rest.join("=").replace(/^"|"$/g, "");
    }
    if (name) out[name] = values;
  }
  return out;
}

function journeysFor(ids) {
  return [
    { name: "welcome", method: "GET", path: "/", anon: true, samples: 5 },
    { name: "login", method: "GET", path: "/login", anon: true, samples: 5 },
    { name: "Pulse feed, first page", method: "GET", path: "/api/feed?filter=all", samples: 5 },
    { name: "Pulse feed, next page", method: "GET", path: "/api/feed?filter=all&cursor=__CURSOR__", samples: 5 },
    { name: "Post detail", method: "GET", path: `/p/${ids.postId}`, samples: 5, optional: !ids.postId },
    { name: "Create post", method: "POST", path: "/api/posts", samples: 1, write: true, body: () => ({ type: "POST", body: `Wire ledger ${Date.now()}`, audienceId: `university:${ids.universityId}` }) },
    { name: "Communities hub", method: "GET", path: "/api/communities", samples: 5 },
    { name: "Community page", method: "GET", path: `/c/${ids.communitySlug}`, samples: 5, optional: !ids.communitySlug },
    { name: "Events hub", method: "GET", path: "/api/events?tab=for-you", samples: 5 },
    { name: "Event detail", method: "GET", path: `/events/${ids.eventId}`, samples: 5, optional: !ids.eventId },
    { name: "RSVP", method: "POST", path: `/api/events/${ids.eventId}/rsvp`, samples: 1, write: true, body: () => ({ status: "GOING" }), optional: !ids.eventId },
    { name: "Profile", method: "GET", path: `/profile/${ids.username}`, samples: 5 },
  ];
}

async function main() {
  loadEnv();
  if (!existsSync(".next/BUILD_ID")) throw new Error("No production build. Run `npm run build` first.");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const dbTarget = new URL(databaseUrl);
  const db = new PrismaClient();
  const student = await db.user.findFirst({
    where: { email: process.env.PERF_STUDENT ?? "student@nova.edu.ng" },
    select: { id: true, universityId: true, username: true },
  });
  if (!student) throw new Error("No seeded student");
  const [post, community, event] = await Promise.all([
    db.post.findFirst({ where: { universityId: student.universityId, status: "ACTIVE", communityId: null }, select: { id: true }, orderBy: { createdAt: "desc" } }),
    db.community.findFirst({ where: { universityId: student.universityId, status: "ACTIVE" }, select: { slug: true } }),
    db.event.findFirst({
      where: { universityId: student.universityId, status: "SCHEDULED", startsAt: { gt: new Date() } },
      select: { id: true },
      orderBy: { startsAt: "asc" },
    }),
  ]);

  const token = randomBytes(32).toString("base64url");
  await db.session.create({
    data: {
      userId: student.id,
      universityId: student.universityId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  const csrf = process.env.AUTH_SECRET
    ? createHmac("sha256", process.env.AUTH_SECRET).update(`csrf:${token}`).digest("hex")
    : "";
  const cookie = `konnekt_session=${token}; konnekt_csrf=${csrf}`;
  const ids = {
    universityId: student.universityId,
    username: student.username,
    postId: post?.id,
    communitySlug: community?.slug,
    eventId: event?.id,
  };
  const journeys = journeysFor(ids).filter((journey) => !journey.optional);

  // Resolve a real cursor.
  let cursor = "";
  try {
    const response = await fetch(`${process.env.BASE_URL ?? "http://127.0.0.1:3300"}/api/feed?filter=all`, {
      headers: { cookie, "x-perf-trace": SECRET },
    });
    cursor = (await response.json())?.nextCursor ?? "";
  } catch {
    /* no cursor row */
  }
  if (!cursor) journeys.splice(journeys.findIndex((row) => row.name.includes("next page")), 1);
  for (const journey of journeys) journey.path = journey.path.replace("__CURSOR__", encodeURIComponent(cursor));

  mkdirSync("perf", { recursive: true });
  const runs = [];
  for (const [index, latency] of LATENCIES.entries()) {
    const port = 3300 + index;
    const proxy = await startWireLatencyProxy({
      targetHost: dbTarget.hostname,
      targetPort: Number(dbTarget.port || 5432),
      latencyMs: latency,
    });
    const base = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: "development",
      DATABASE_URL: databaseUrlThrough(databaseUrl, proxy.port),
      PERF_TRACE_SECRET: SECRET,
      PORT: String(port),
    };
    const log = createWriteStream(`perf/wire-${latency}ms-app.log`, { flags: "w" });
    const app = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
      cwd: ROOT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    app.stdout.pipe(log);
    app.stderr.pipe(log);
    try {
      await waitForHealth(base);
      const results = [];
      for (const journey of journeys) {
        const samples = [];
        for (let sample = 0; sample < journey.samples; sample += 1) {
          const body = journey.body?.();
          proxy.reset();
          const started = performance.now();
          const response = await fetch(`${base}${journey.path}`, {
            method: journey.method,
            headers: {
              ...(journey.anon ? {} : { cookie, "x-konnekt-csrf": csrf }),
              "x-perf-trace": SECRET,
              ...(body ? { "content-type": "application/json" } : {}),
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
            redirect: "manual",
          });
          const bytes = (await response.arrayBuffer()).byteLength;
          const wallMs = performance.now() - started;
          await sleep(80);
          const stats = proxy.snapshot();
          const timing = parseTiming(response.headers.get("server-timing"));
          samples.push({
            status: response.status,
            wallMs,
            bytes,
            ...stats,
            dbQueries: Number(String(timing.db?.desc ?? "0").split(" ")[0] ?? 0),
            dbRounds: Number(String(timing.db?.desc ?? "").match(/rounds (\d+)/)?.[1] ?? 0),
            redisCommands: Number(String(timing.redis?.desc ?? "0").split(" ")[0] ?? 0),
          });
        }
        const usable = samples.filter((sample) => sample.status < 400);
        const rows = usable.length ? usable : samples;
        results.push({
          name: journey.name,
          status: samples[0]?.status,
          samples: rows.length,
          wallMs: median(rows.map((row) => row.wallMs)),
          bytes: Math.max(...rows.map((row) => row.bytes)),
          connections: median(rows.map((row) => row.connections)),
          startups: median(rows.map((row) => row.startups)),
          authRequests: median(rows.map((row) => row.authRequests)),
          roundTrips: median(rows.map((row) => row.roundTrips)),
          backendMessages: median(rows.map((row) => row.backendMessages)),
          frontendMessages: median(rows.map((row) => row.frontendMessages)),
          transactions: median(rows.map((row) => row.transactionStatements)),
          begin: median(rows.map((row) => row.begin)),
          commit: median(rows.map((row) => row.commit)),
          rollback: median(rows.map((row) => row.rollback)),
          savepoint: median(rows.map((row) => row.savepoint)),
          set: median(rows.map((row) => row.set)),
          setConfig: median(rows.map((row) => row.setConfig)),
          dataStatements: median(rows.map((row) => row.dataStatements)),
          statements: median(rows.map((row) => row.statements)),
          dbQueries: median(rows.map((row) => row.dbQueries)),
          dbRounds: median(rows.map((row) => row.dbRounds)),
          redisCommands: median(rows.map((row) => row.redisCommands)),
        });
      }
      runs.push({ latencyMs: latency, results });
    } finally {
      await stop(app);
      await proxy.close();
      log.end();
    }
  }

  await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  await db.$disconnect();
  writeFileSync("perf/wire-ledger.json", JSON.stringify({ measuredAt: new Date().toISOString(), runs }, null, 2));

  const lines = [
    "# Wire round-trip ledger",
    "",
    "Measured by the Postgres wire proxy. **roundTrips** counts server `ReadyForQuery`",
    "replies (plus authentication requests); **data** counts Parse/Query statements;",
    "**tx** counts BEGIN/COMMIT/ROLLBACK/SAVEPOINT; **set** counts SET/set_config.",
    "Values are the median of warm samples. Writes use one sample.",
    "",
  ];
  for (const run of runs) {
    lines.push(`## ${run.latencyMs} ms added RTT`, "");
    lines.push("| Journey | Status | Wall | Round trips | Data | Tx | Set | Conn | Startup/Auth | Prisma q | Trace rounds | Redis | Bytes |");
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const row of run.results) {
      lines.push(
        `| ${row.name} | ${row.status} | ${row.wallMs.toFixed(1)} ms | **${row.roundTrips}** | ${row.dataStatements} | ${row.transactions} | ${row.set} | ${row.connections} | ${row.startups}/${row.authRequests} | ${row.dbQueries} | ${row.dbRounds} | ${row.redisCommands} | ${row.bytes} |`,
      );
    }
    lines.push("");
  }
  writeFileSync("docs/PERFORMANCE-LEDGER.md", `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
