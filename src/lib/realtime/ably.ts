import "server-only";
import { REALTIME_TOKEN_TTL_MS } from "./lifecycle";
import {
  inboxChannel,
  safePointer,
  type PointerEvent,
  type RealtimeGateway,
  type RealtimeToken,
} from "./types";

const REST = "https://rest.ably.io";
const TOKEN_TTL_MS = REALTIME_TOKEN_TTL_MS;

export interface AblyOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
}

function splitKey(apiKey: string): { name: string; secret: string } | null {
  const index = apiKey.indexOf(":");
  if (index <= 0 || index === apiKey.length - 1) return null;
  return { name: apiKey.slice(0, index), secret: apiKey.slice(index + 1) };
}

/**
 * Ably REST gateway. The server key never reaches the browser: clients receive
 * a token of at most one hour (currently 15 minutes) whose capability is
 * `subscribe` on their own inbox channel only. Publishing is done server-side
 * with the root key.
 */
export class AblyGateway implements RealtimeGateway {
  readonly mode = "ably" as const;
  private readonly key: { name: string; secret: string } | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AblyOptions) {
    this.key = splitKey(options.apiKey);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  get configured(): boolean {
    return this.key !== null;
  }

  channelFor(userId: string): string {
    return inboxChannel(userId);
  }

  private authHeader(): string {
    if (!this.key) throw new Error("Ably key missing");
    return `Basic ${Buffer.from(`${this.key.name}:${this.key.secret}`).toString("base64")}`;
  }

  async publishPointer(userId: string, event: PointerEvent): Promise<boolean> {
    if (!this.key) return false;
    try {
      const response = await this.fetchImpl(
        `${REST}/channels/${encodeURIComponent(this.channelFor(userId))}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: this.authHeader(),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ name: event.type, data: safePointer(event) }),
          signal: AbortSignal.timeout(4_000),
        },
      );
      return response.ok;
    } catch {
      return false;
    }
  }

  async issueToken(userId: string): Promise<RealtimeToken | null> {
    if (!this.key) return null;
    try {
      const response = await this.fetchImpl(`${REST}/keys/${encodeURIComponent(this.key.name)}/requestToken`, {
        method: "POST",
        headers: {
          Authorization: this.authHeader(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ttl: TOKEN_TTL_MS,
          clientId: userId,
          capability: JSON.stringify({ [this.channelFor(userId)]: ["subscribe"] }),
        }),
        signal: AbortSignal.timeout(4_000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { token?: unknown; expires?: unknown };
      if (typeof body.token !== "string") return null;
      return {
        token: body.token,
        expiresAt: typeof body.expires === "number" ? body.expires : Date.now() + TOKEN_TTL_MS,
      };
    } catch {
      return null;
    }
  }
}
