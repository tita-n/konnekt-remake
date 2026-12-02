#!/usr/bin/env node
/**
 * Local capacity probe. Creates one real session, then keeps a fixed number of
 * concurrent feed requests in flight for a short window. This measures one
 * Node process and one local Postgres on this machine, not Vercel or Neon.
 *
 * Usage: BASE_URL=http://127.0.0.1:3100 LOAD_CONCURRENCY=20 LOAD_SECONDS=20 node scripts/perf-load.mjs
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const CONCURRENCY = Math.max(1, Number(process.env.LOAD_CONCURRENCY ?? 20));
const SECONDS = Math.max(5, Number(process.env.LOAD_SECONDS ?? 20));
const STUDENT = process.env.PERF_STUDENT ?? "student@nova.edu.ng";

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function pct(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)].toFixed(1));
}

async function main() {
  const db = new PrismaClient();
  const student = await db.user.findFirst({ where: { email: STUDENT }, select: { id: true, universityId: true } });
  if (!student) throw new Error(`No seeded student ${STUDENT}`);
  const token = randomBytes(32).toString("base64url");
  await db.session.create({
    data: {
      userId: student.id,
      universityId: student.universityId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  const authSecret = process.env.AUTH_SECRET ?? "";
  const csrf = authSecret ? createHmac("sha256", authSecret).update(`csrf:${token}`).digest("hex") : "";
  const cookie = `konnekt_session=${token}; konnekt_csrf=${csrf}`;

  const latencies = [];
  const statuses = new Map();
  let errors = 0;
  let stopped = false;
  const deadline = Date.now() + SECONDS * 1000;

  async function worker() {
    while (!stopped) {
      const start = performance.now();
      try {
        const response = await fetch(`${BASE}/api/feed?filter=all`, {
          headers: { cookie },
          signal: AbortSignal.timeout(30_000),
        });
        await response.arrayBuffer();
        statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
        if (!response.ok) errors += 1;
      } catch {
        errors += 1;
      }
      latencies.push(performance.now() - start);
      if (Date.now() >= deadline) stopped = true;
    }
  }

  const started = Date.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const elapsed = (Date.now() - started) / 1000;
  await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  await db.$disconnect();

  const result = {
    base: BASE,
    measuredAt: new Date().toISOString(),
    concurrency: CONCURRENCY,
    seconds: Number(elapsed.toFixed(2)),
    requests: latencies.length,
    rps: Number((latencies.length / elapsed).toFixed(1)),
    errors,
    statuses: Object.fromEntries(statuses),
    p50Ms: pct(latencies, 50),
    p95Ms: pct(latencies, 95),
    p99Ms: pct(latencies, 99),
    maxMs: Number(Math.max(...latencies, 0).toFixed(1)),
  };
  writeFileSync("perf/load.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
