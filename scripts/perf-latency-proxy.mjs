#!/usr/bin/env node
/**
 * Fixed-latency TCP/HTTP proxy used by the local performance harness.
 *
 * It adds `--latency` milliseconds to every chunk in both directions without
 * touching payloads, so the app talks to the same local Postgres (or Redis REST
 * endpoint) through a link that behaves like a distant region. No credentials
 * are logged. Bound to 127.0.0.1 only.
 *
 * CLI:
 *   node scripts/perf-latency-proxy.mjs --latency 60 \
 *     --tcp-listen 55434 --tcp-target 127.0.0.1:55432
 *
 *   node scripts/perf-latency-proxy.mjs --latency 60 \
 *     --http-listen 6380 --http-target http://127.0.0.1:6379
 */
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { Transform } from "node:stream";

class DelayTransform extends Transform {
  constructor(latencyMs) {
    super();
    this.latencyMs = latencyMs;
  }

  _transform(chunk, encoding, callback) {
    setTimeout(() => {
      this.push(chunk);
      callback();
    }, this.latencyMs);
  }

  _flush(callback) {
    setTimeout(callback, this.latencyMs);
  }
}

function delayedPipe(source, destination, latencyMs) {
  if (latencyMs <= 0) {
    source.pipe(destination);
    return;
  }
  source.pipe(new DelayTransform(latencyMs)).pipe(destination);
}

export function startTcpLatencyProxy({ targetHost, targetPort, latencyMs, listenPort = 0 }) {
  const connections = new Set();
  const server = net.createServer((client) => {
    const upstream = net.connect({ host: targetHost, port: targetPort });
    connections.add(client);
    connections.add(upstream);
    const cleanup = () => {
      connections.delete(client);
      connections.delete(upstream);
      client.destroy();
      upstream.destroy();
    };
    client.on("error", cleanup);
    upstream.on("error", cleanup);
    client.on("close", cleanup);
    upstream.on("close", cleanup);
    delayedPipe(client, upstream, latencyMs);
    delayedPipe(upstream, client, latencyMs);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "127.0.0.1", () => {
      resolve({
        server,
        port: server.address().port,
        close: () =>
          new Promise((done) => {
            for (const socket of connections) socket.destroy();
            connections.clear();
            server.close(() => done());
          }),
      });
    });
  });
}

export function startHttpLatencyProxy({ target, latencyMs, listenPort = 0 }) {
  const targetUrl = new URL(target);
  const transport = targetUrl.protocol === "https:" ? https : http;
  const server = http.createServer((request, response) => {
    const upstream = transport.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || undefined,
        method: request.method,
        path: `${targetUrl.pathname.replace(/\/$/, "")}${request.url ?? "/"}`,
        headers: request.headers,
      },
      (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
        delayedPipe(upstreamResponse, response, latencyMs);
      },
    );
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "latency proxy upstream failed" }));
    });
    request.pipe(upstream);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "127.0.0.1", () => {
      resolve({
        server,
        port: server.address().port,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key?.startsWith("--")) continue;
    values[key.slice(2)] = argv[index + 1];
    index += 1;
  }
  return values;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const latencyMs = Number(args.latency ?? 0);
  if (!Number.isInteger(latencyMs) || latencyMs < 0) {
    console.error("--latency must be a non-negative integer");
    process.exit(1);
  }
  const starts = [];
  if (args["tcp-target"]) {
    const [targetHost, port] = String(args["tcp-target"]).split(":");
    starts.push(
      startTcpLatencyProxy({
        targetHost,
        targetPort: Number(port),
        latencyMs,
        listenPort: Number(args["tcp-listen"] ?? 0),
      }).then((proxy) => {
        console.log(`TCP proxy 127.0.0.1:${proxy.port} -> ${targetHost}:${port} (+${latencyMs} ms)`);
        return proxy;
      }),
    );
  }
  if (args["http-target"]) {
    starts.push(
      startHttpLatencyProxy({
        target: args["http-target"],
        latencyMs,
        listenPort: Number(args["http-listen"] ?? 0),
      }).then((proxy) => {
        console.log(`HTTP proxy 127.0.0.1:${proxy.port} -> ${args["http-target"]} (+${latencyMs} ms)`);
        return proxy;
      }),
    );
  }
  if (starts.length === 0) {
    console.error("Provide --tcp-target host:port and/or --http-target URL");
    process.exit(1);
  }
  Promise.all(starts).then((proxies) => {
    const shutdown = () => Promise.all(proxies.map((proxy) => proxy.close())).then(() => process.exit(0));
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  });
}
