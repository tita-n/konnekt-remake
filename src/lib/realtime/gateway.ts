import "server-only";
import { env } from "@/lib/env";
import { AblyGateway } from "./ably";
import { PollingGateway } from "./polling";
import type { PointerEvent, RealtimeGateway, RealtimeToken } from "./types";

/**
 * Circuit breaker. Three consecutive transport failures open it for 30 seconds;
 * while open every client is told to poll. A single success closes it again.
 * Publishing never throws into the send path: a failure only means the
 * recipient's polling safety net has to pick the message up.
 */
const FAILURE_THRESHOLD = 3;
const OPEN_MS = 30_000;

interface BreakerState {
  failures: number;
  openUntil: number;
}

const breaker: BreakerState = { failures: 0, openUntil: 0 };

const polling = new PollingGateway();
let ably: AblyGateway | null = null;
let injected: RealtimeGateway | null = null;

export function realtimeMode(): "ably" | "polling" {
  return env.REALTIME_MODE === "ably" && Boolean(env.ABLY_API_KEY) ? "ably" : "polling";
}

export function breakerOpen(now = Date.now()): boolean {
  return now < breaker.openUntil;
}

export function recordRealtimeFailure(now = Date.now()): void {
  breaker.failures += 1;
  if (breaker.failures >= FAILURE_THRESHOLD) {
    breaker.openUntil = now + OPEN_MS;
    breaker.failures = 0;
  }
}

export function recordRealtimeSuccess(): void {
  breaker.failures = 0;
  breaker.openUntil = 0;
}

export function __resetRealtimeBreaker(): void {
  breaker.failures = 0;
  breaker.openUntil = 0;
  ably = null;
  injected = null;
}

/** Test seam: inject a gateway without touching the network. */
export function __setRealtimeGateway(gateway: RealtimeGateway | null): void {
  injected = gateway;
}

export function getRealtimeGateway(): RealtimeGateway {
  if (injected) return injected;
  if (realtimeMode() !== "ably" || breakerOpen()) return polling;
  if (!ably) ably = new AblyGateway({ apiKey: env.ABLY_API_KEY! });
  return ably;
}

export async function issueRealtimeToken(userId: string): Promise<{
  mode: "ably" | "polling";
  token?: string;
  expiresAt?: number;
}> {
  if (realtimeMode() !== "ably" || breakerOpen()) return { mode: "polling" };
  const gateway = getRealtimeGateway();
  if (gateway.mode !== "ably") return { mode: "polling" };
  const token: RealtimeToken | null = await gateway.issueToken(userId);
  if (!token) {
    recordRealtimeFailure();
    return { mode: "polling" };
  }
  recordRealtimeSuccess();
  return { mode: "ably", token: token.token, expiresAt: token.expiresAt };
}

/**
 * Fan-out happens here: one pointer per recipient, never per conversation.
 * Failures are swallowed after opening the breaker, so the send response is
 * never turned into an error by the transport.
 */
export async function publishMessagePointer(
  recipientIds: string[],
  event: PointerEvent,
): Promise<void> {
  if (realtimeMode() !== "ably" || breakerOpen()) return;
  const gateway = getRealtimeGateway();
  if (gateway.mode !== "ably") return;
  let failed = false;
  await Promise.all(
    recipientIds.map(async (userId) => {
      const ok = await gateway.publishPointer(userId, event);
      if (!ok) failed = true;
    }),
  );
  if (failed) recordRealtimeFailure();
  else recordRealtimeSuccess();
}
