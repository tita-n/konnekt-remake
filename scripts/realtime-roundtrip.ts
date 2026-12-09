/**
 * Staging-only realtime round trip.
 *
 * Proves the exact production path rather than a mock: mint a subscribe-only
 * token for one inbox channel with the server key, subscribe with it, publish a
 * pointer-only event with the server key, and assert the client receives the
 * same payload with no extra fields.
 *
 * Requires ABLY_API_KEY (publish + token capabilities). It never prints the key
 * or the token. Run from the staging environment via
 * .github/workflows/staging-realtime.yml; safe to run locally when the key is
 * exported.
 */
import { randomUUID } from "node:crypto";
import { createClient } from "@ably/pubsub-device";
import { createHttpClient } from "@ably/pubsub-server";

interface Pointer {
  type: "message";
  conversationId: string;
  seq: number;
  sentAt: string;
  hint: string;
}

const timeoutMs = 15_000;

function fail(message: string): never {
  console.error(`realtime-roundtrip: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const key = process.env.ABLY_API_KEY?.trim();
  if (!key) fail("ABLY_API_KEY is not set; refusing to pretend a round trip happened.");

  const runId = randomUUID();
  const userId = `roundtrip-${runId}`;
  const channel = `inbox:${userId}`;
  const pointer: Pointer = {
    type: "message",
    conversationId: `conversation-${runId}`,
    seq: 1,
    sentAt: new Date().toISOString(),
    hint: "m",
  };

  const rest = createHttpClient({ key });
  const tokenRequest = await rest.auth.createTokenRequest({
    clientId: userId,
    ttl: 60_000,
    capability: JSON.stringify({ [channel]: ["subscribe"] }),
  });

  // The device client is what the browser runs, so the round trip proves that
  // exact side; the token carries the client ID it requires.
  const realtime = createClient({
    clientId: userId,
    authCallback: (_params, callback) => callback(null, tokenRequest),
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out connecting to Ably")), timeoutMs);
      realtime.connection.once("connected", () => {
        clearTimeout(timer);
        resolve();
      });
      realtime.connection.once("failed", (state) => {
        clearTimeout(timer);
        reject(new Error(`Ably connection failed: ${state.reason?.message ?? "unknown"}`));
      });
    });

    const channelRef = realtime.channels.get(channel);
    const received = new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for the pointer")), timeoutMs);
      const listener = (message: { data?: unknown }) => {
        clearTimeout(timer);
        void channelRef.unsubscribe(listener);
        resolve(message.data as Record<string, unknown>);
      };
      void channelRef.subscribe(listener).catch(reject);
    });

    await rest.channels.get(channel).publish("pointer", pointer);
    const data = await received;

    const expectedKeys = ["conversationId", "hint", "seq", "sentAt", "type"].sort();
    const actualKeys = Object.keys(data).sort();
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
      fail(`pointer carried unexpected fields: ${actualKeys.join(", ")}`);
    }
    if (JSON.stringify(data) !== JSON.stringify(pointer)) {
      fail("received pointer does not match the published pointer");
    }
    console.log(`realtime-roundtrip: received pointer for ${pointer.conversationId} seq ${pointer.seq}`);
  } finally {
    realtime.close();
  }
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
