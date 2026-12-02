#!/usr/bin/env node
/**
 * Postgres wire proxy for the round-trip ledger.
 *
 * Unlike the old latency proxy, this delays *server replies*, not every TCP
 * chunk. A request that waits for one reply pays one latency; a 100-statement
 * pipeline sent before the server replies still pays one. It also parses the
 * protocol messages so the ledger can count true round trips, transactions,
 * SET/set_config statements and data statements instead of Prisma calls.
 */
import net from "node:net";

const FRONTEND_TYPES = new Set([
  "B", // Bind
  "C", // Close
  "D", // Describe
  "E", // Execute
  "F", // FunctionCall
  "H", // Flush
  "P", // Parse
  "Q", // Query
  "S", // Sync
  "X", // Terminate
  "d", // CopyData
  "c", // CopyDone
  "f", // CopyFail
  "p", // Password
]);

function newStats() {
  return {
    connections: 0,
    startups: 0,
    authRequests: 0,
    roundTrips: 0,
    syncs: 0,
    queries: 0,
    parses: 0,
    executes: 0,
    statements: 0,
    dataStatements: 0,
    transactionStatements: 0,
    sessionStatements: 0,
    begin: 0,
    commit: 0,
    rollback: 0,
    savepoint: 0,
    set: 0,
    setConfig: 0,
    frontendMessages: 0,
    backendMessages: 0,
  };
}

function cstring(buffer, offset, end) {
  const zero = buffer.indexOf(0, offset);
  if (zero === -1 || zero >= end) return "";
  return buffer.subarray(offset, zero).toString("utf8");
}

function classifySql(sql, stats) {
  const text = sql.replace(/^\s+/, "");
  const word = text.match(/^[a-z]+/i)?.[0]?.toUpperCase() ?? "";
  stats.statements += 1;
  if (word === "BEGIN" || word === "START") {
    stats.begin += 1;
    stats.transactionStatements += 1;
    return;
  }
  if (word === "COMMIT" || word === "END") {
    stats.commit += 1;
    stats.transactionStatements += 1;
    return;
  }
  if (word === "ROLLBACK") {
    stats.rollback += 1;
    stats.transactionStatements += 1;
    return;
  }
  if (word === "SAVEPOINT" || word === "RELEASE") {
    stats.savepoint += 1;
    stats.transactionStatements += 1;
    return;
  }
  if (word === "SET" || /set_config\s*\(/i.test(text)) {
    stats.set += 1;
    if (/set_config\s*\(/i.test(text)) stats.setConfig += 1;
    stats.sessionStatements += 1;
    return;
  }
  stats.dataStatements += 1;
}

function makeFrontendParser(stats, onMessage) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 5) {
      const type = String.fromCharCode(buffer[0]);
      if (FRONTEND_TYPES.has(type)) {
        const length = buffer.readInt32BE(1);
        if (length < 4 || length > 1_000_000_000) {
          buffer = Buffer.alloc(0);
          break;
        }
        if (buffer.length < length + 1) break;
        const payload = buffer.subarray(5, length + 1);
        buffer = buffer.subarray(length + 1);
        stats.frontendMessages += 1;
        onMessage(type, payload);
        continue;
      }
      const length = buffer.readInt32BE(0);
      if (length < 8 || length > 1_000_000) {
        buffer = Buffer.alloc(0);
        break;
      }
      if (buffer.length < length) break;
      const payload = buffer.subarray(4, length);
      buffer = buffer.subarray(length);
      stats.startups += 1;
      onMessage("startup", payload);
    }
  };
}

function makeBackendParser(stats) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 5) {
      const type = String.fromCharCode(buffer[0]);
      const length = buffer.readInt32BE(1);
      if (length < 4 || length > 1_000_000_000) {
        buffer = Buffer.alloc(0);
        break;
      }
      if (buffer.length < length + 1) break;
      const payload = buffer.subarray(5, length + 1);
      buffer = buffer.subarray(length + 1);
      stats.backendMessages += 1;
      if (type === "R") stats.authRequests += 1;
      if (type === "Z") stats.roundTrips += 1;
    }
  };
}

export function startWireLatencyProxy({ targetHost, targetPort, latencyMs, listenPort = 0 }) {
  const connections = new Set();
  const stats = newStats();
  const sockets = new Set();
  const server = net.createServer((client) => {
    stats.connections += 1;
    const upstream = net.connect({ host: targetHost, port: targetPort });
    connections.add(client);
    connections.add(upstream);
    const socketState = { destroyed: false };
    sockets.add(socketState);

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

    const backend = makeBackendParser(stats);
    const frontend = makeFrontendParser(stats, (type, payload) => {
      if (type === "Q") {
        stats.queries += 1;
        classifySql(payload.toString("utf8"), stats);
      } else if (type === "P") {
        stats.parses += 1;
        // Parse: statement-name cstring, then query cstring.
        const nameEnd = payload.indexOf(0);
        if (nameEnd !== -1) classifySql(cstring(payload, nameEnd + 1, payload.length), stats);
      } else if (type === "E") {
        stats.executes += 1;
      } else if (type === "S") {
        stats.syncs += 1;
      }
    });

    client.on("data", (chunk) => {
      frontend(chunk);
      upstream.write(chunk);
    });

    upstream.on("data", (chunk) => {
      backend(chunk);
      const deliver = () => {
        if (!socketState.destroyed) client.write(chunk);
      };
      if (latencyMs <= 0) deliver();
      else setTimeout(deliver, latencyMs);
    });

    const end = () => {
      socketState.destroyed = true;
    };
    client.on("end", end);
    upstream.on("end", end);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listenPort, "127.0.0.1", () => {
      resolve({
        server,
        port: server.address().port,
        stats,
        reset: () => Object.assign(stats, newStats()),
        snapshot: () => structuredClone(stats),
        close: () =>
          new Promise((done) => {
            for (const socket of connections) socket.destroy();
            connections.clear();
            for (const state of sockets) state.destroyed = true;
            server.close(() => done());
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
  const [host, port] = String(args["tcp-target"] ?? "").split(":");
  if (!host || !port) {
    console.error("Provide --tcp-target host:port");
    process.exit(1);
  }
  const proxy = await startWireLatencyProxy({
    targetHost: host,
    targetPort: Number(port),
    latencyMs,
    listenPort: Number(args["tcp-listen"] ?? 0),
  });
  console.log(`wire proxy 127.0.0.1:${proxy.port} -> ${host}:${port} (+${latencyMs} ms per reply)`);
  const shutdown = () => proxy.close().then(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
