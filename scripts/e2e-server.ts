import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { guardFromEnvironment } from "./e2e-guard";

/**
 * Playwright's web server. The only database URL this process (and every Next
 * worker it starts) receives is the guarded E2E_DATABASE_URL.
 *
 * Next dev restarts its server child when the V8 heap passes 80% of its limit.
 * The full suite is long enough to trigger that restart; a test that happens to
 * navigate during the short restart window otherwise sees ERR_CONNECTION_RESET
 * or ERR_CONNECTION_REFUSED and becomes a retry flake. Keep Next on an internal
 * port and put a small retrying proxy on the public E2E port so requests wait
 * for the restarted server instead of surfacing that transient error.
 */
const e2eUrl = guardFromEnvironment();
const port = Number(process.env.E2E_PORT ?? "3101");
const internalPort = port + 1;
const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

const upstreamHost = "127.0.0.1";
const MAX_RETRY_MS = 60_000;
const RETRY_DELAY_MS = 200;

const proxy = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  let aborted = false;
  req.on("aborted", () => {
    aborted = true;
  });
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    if (aborted) return;
    const body = Buffer.concat(chunks);
    const headers: http.OutgoingHttpHeaders = { ...req.headers };
    delete headers["transfer-encoding"];
    delete headers.connection;
    headers.host = `localhost:${port}`;
    if (body.length > 0) {
      headers["content-length"] = String(body.length);
    } else if (req.method === "GET" || req.method === "HEAD") {
      delete headers["content-length"];
    }
    const deadline = Date.now() + MAX_RETRY_MS;
    const idempotent = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";

    const attempt = () => {
      if (aborted || res.destroyed) return;
      const upstream = http.request(
        {
          host: upstreamHost,
          port: internalPort,
          method: req.method,
          path: req.url,
          headers,
          agent: false,
        },
        (upstreamRes) => {
          if (aborted || res.destroyed) {
            upstreamRes.destroy();
            return;
          }
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.on("error", (error) => res.destroy(error));
          upstreamRes.pipe(res);
        },
      );
      upstream.on("error", (error) => {
        upstream.destroy();
        if (aborted || res.destroyed) return;
        const code = (error as NodeJS.ErrnoException).code;
        // Retry safe reads while the dev server restarts. A write is retried
        // only when the connection was refused (never reached Next), so a
        // processed request cannot be duplicated.
        const canRetry = idempotent || code === "ECONNREFUSED";
        if (canRetry && Date.now() < deadline) {
          setTimeout(attempt, RETRY_DELAY_MS);
          return;
        }
        if (!res.headersSent) {
          res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
          res.end("Upstream Next dev server did not recover in time.");
        } else {
          res.destroy();
        }
      });
      upstream.end(body);
    };
    attempt();
  });
});

proxy.on("upgrade", (req, clientSocket, head) => {
  let closed = false;
  clientSocket.on("error", () => {
    closed = true;
  });
  clientSocket.on("close", () => {
    closed = true;
  });
  const deadline = Date.now() + MAX_RETRY_MS;

  const connect = () => {
    if (closed) return;
    const upstream = net.connect(internalPort, upstreamHost, () => {
      const headerLines: string[] = [];
      for (let index = 0; index < req.rawHeaders.length; index += 2) {
        headerLines.push(`${req.rawHeaders[index]}: ${req.rawHeaders[index + 1]}`);
      }
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headerLines.join("\r\n")}\r\n\r\n`);
      if (head.length > 0) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on("error", () => {
      upstream.destroy();
      if (closed) return;
      if (Date.now() < deadline) {
        setTimeout(connect, RETRY_DELAY_MS);
        return;
      }
      clientSocket.destroy();
    });
  };
  connect();
});

proxy.on("error", (error) => {
  console.error(`E2E proxy failed: ${error.message}`);
  process.exit(1);
});

proxy.listen(port, () => {
  const child = spawn(process.execPath, [nextBin, "dev", "-p", String(internalPort)], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
      E2E: "1",
      // The suite intentionally logs the same seeded student in dozens of times.
      // Give the in-process test limiter enough headroom while production keeps
      // its real per-IP and per-identifier windows.
      RATE_LIMIT_MULTIPLIER: "10",
      // Keep one dev process and enough V8 headroom that the long suite does
      // not cross the default threshold; if it does restart, the proxy above
      // holds requests until the restarted server is accepting connections.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=10240`.trim(),
      DATABASE_URL: e2eUrl,
      // Keep scripts that inspect the dedicated DB explicit, never the demo URL.
      DEV_DATABASE_URL: process.env.DEV_DATABASE_URL,
    },
  });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      child.kill(signal);
      proxy.close();
    });
  }
  child.on("exit", (code) => {
    proxy.close();
    process.exit(code ?? 1);
  });
});
