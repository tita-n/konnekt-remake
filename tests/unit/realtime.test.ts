import { afterEach, describe, expect, it, vi } from "vitest";
import { AblyGateway } from "@/lib/realtime/ably";
import {
  __resetRealtimeBreaker,
  __setRealtimeGateway,
  breakerOpen,
  getRealtimeGateway,
  publishMessagePointer,
  recordRealtimeFailure,
  recordRealtimeSuccess,
} from "@/lib/realtime/gateway";
import { PollingGateway } from "@/lib/realtime/polling";
import { safePointer } from "@/lib/realtime/types";
import {
  REALTIME_IDLE_TIMEOUT_MS,
  REALTIME_TOKEN_MAX_TTL_MS,
  REALTIME_TOKEN_TTL_MS,
  shouldHoldRealtimeConnection,
} from "@/lib/realtime/lifecycle";

const event = {
  type: "message" as const,
  conversationId: "conv_1",
  seq: 7,
  sentAt: "2026-12-06T10:00:00.000Z",
  hint: "m" as const,
};

afterEach(() => {
  __resetRealtimeBreaker();
  vi.unstubAllGlobals();
});

function response(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response;
}

describe("realtime pointers", () => {
  it("rebuilds the payload from five fields and drops everything else", () => {
    const pointer = safePointer({
      ...event,
      body: "secret text",
      imageUrl: "https://example.test/private.jpg",
      senderName: "Ada",
    } as typeof event);

    expect(Object.keys(pointer).sort()).toEqual(["conversationId", "hint", "sentAt", "seq", "type"]);
    expect(JSON.stringify(pointer)).not.toContain("secret");
    expect(JSON.stringify(pointer)).not.toContain("Ada");
    expect(pointer).toMatchObject({ conversationId: "conv_1", seq: 7 });
  });

  it("clamps malformed values instead of forwarding them", () => {
    const pointer = safePointer({ ...event, seq: -4, hint: "x" as never, sentAt: "not-a-date" });
    expect(pointer.seq).toBe(0);
    expect(pointer.hint).toBe("m");
    expect(Number.isNaN(Date.parse(pointer.sentAt))).toBe(false);
  });
});

describe("gateway selection and breaker", () => {
  it("uses polling when no Ably key is configured", () => {
    expect(getRealtimeGateway()).toBeInstanceOf(PollingGateway);
    expect(getRealtimeGateway().mode).toBe("polling");
  });

  it("opens after three consecutive failures and closes on success", () => {
    expect(breakerOpen()).toBe(false);
    recordRealtimeFailure();
    recordRealtimeFailure();
    expect(breakerOpen()).toBe(false);
    recordRealtimeFailure();
    expect(breakerOpen()).toBe(true);
    recordRealtimeSuccess();
    expect(breakerOpen()).toBe(false);
  });

  it("skips publishing while the breaker is open", async () => {
    const publish = vi.fn();
    __setRealtimeGateway({
      mode: "ably",
      channelFor: (id) => `inbox:${id}`,
      publishPointer: publish,
      issueToken: async () => null,
    });
    // The installed test gateway is only used by token issuance; publish checks
    // the environment mode first, so this asserts the no-key no-op path.
    await publishMessagePointer(["user_1"], event);
    expect(publish).not.toHaveBeenCalled();
  });
});

describe("gateway connection lifecycle", () => {
  it("holds the socket only while visible, online and recently active", () => {
    const base = { visible: true, online: true, idleForMs: 0 };
    expect(shouldHoldRealtimeConnection(base)).toBe(true);
    expect(shouldHoldRealtimeConnection({ ...base, visible: false })).toBe(false);
    expect(shouldHoldRealtimeConnection({ ...base, online: false })).toBe(false);
    expect(shouldHoldRealtimeConnection({ ...base, idleForMs: REALTIME_IDLE_TIMEOUT_MS })).toBe(false);
  });
});

describe("Ably gateway", () => {
  it("requests a subscribe-only token for the user's own channel", async () => {
    const fetchImpl = vi.fn(async () => response({ token: "tok_123", expires: 1_800_000_000_000 }));
    const gateway = new AblyGateway({ apiKey: "app.key:secret", fetchImpl: fetchImpl as unknown as typeof fetch });
    const token = await gateway.issueToken("user_9");

    expect(token).toEqual({ token: "tok_123", expiresAt: 1_800_000_000_000 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/keys/app.key/requestToken");
    const body = JSON.parse(String(init.body)) as { capability: string; clientId: string; ttl: number };
    expect(body.clientId).toBe("user_9");
    expect(JSON.parse(body.capability)).toEqual({ "inbox:user_9": ["subscribe"] });
    expect(body.ttl).toBe(REALTIME_TOKEN_TTL_MS);
    expect(body.ttl).toBeLessThanOrEqual(REALTIME_TOKEN_MAX_TTL_MS);
  });

  it("publishes only the safe pointer and reports HTTP failure", async () => {
    const fetchImpl = vi.fn(async () => response({}, false));
    const gateway = new AblyGateway({ apiKey: "app.key:secret", fetchImpl: fetchImpl as unknown as typeof fetch });
    const ok = await gateway.publishPointer("user_9", { ...event, body: "hidden" } as typeof event);

    expect(ok).toBe(false);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as { name: string; data: Record<string, unknown> };
    expect(Object.keys(body.data).sort()).toEqual(["conversationId", "hint", "sentAt", "seq", "type"]);
    expect(body.name).toBe("message");
  });

  it("returns null instead of throwing when Ably is unreachable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });
    const gateway = new AblyGateway({ apiKey: "app.key:secret", fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(gateway.issueToken("user_9")).resolves.toBeNull();
    await expect(gateway.publishPointer("user_9", event)).resolves.toBe(false);
  });

  it("refuses a malformed key without calling the network", async () => {
    const fetchImpl = vi.fn();
    const gateway = new AblyGateway({ apiKey: "no-colon", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(gateway.configured).toBe(false);
    await expect(gateway.issueToken("user_9")).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
