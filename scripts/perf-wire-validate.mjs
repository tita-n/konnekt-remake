#!/usr/bin/env node
/** Validate the ledger: one warm SELECT 1 is one reply round trip. */
import { PrismaClient } from "@prisma/client";
import { startWireLatencyProxy } from "./perf-wire-proxy.mjs";

if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile(".env");
  } catch {
    /* optional */
  }
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const target = new URL(databaseUrl);
const proxy = await startWireLatencyProxy({
  targetHost: target.hostname,
  targetPort: Number(target.port || 5432),
  latencyMs: 60,
});
const through = new URL(databaseUrl);
through.hostname = "127.0.0.1";
through.port = String(proxy.port);
const db = new PrismaClient({ datasourceUrl: through.toString() });

try {
  await db.$queryRaw`SELECT 1`;
  proxy.reset();
  const start = performance.now();
  await db.$queryRaw`SELECT 1`;
  const wallMs = performance.now() - start;
  const one = proxy.snapshot();
  console.log(
    JSON.stringify(
      {
        singleSelect: {
          roundTrips: one.roundTrips,
          dataStatements: one.dataStatements,
          connections: one.connections,
          wallMs: Number(wallMs.toFixed(1)),
        },
      },
      null,
      2,
    ),
  );
  if (one.roundTrips !== 1) throw new Error(`expected 1 round trip, got ${one.roundTrips}`);
  console.log("OK: one warm SELECT 1 = one reply round trip");
} finally {
  await db.$disconnect();
  await proxy.close();
}
