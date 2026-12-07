/**
 * Gateway connections are a scarce free-plan resource, so the inbox only holds
 * one while it is visible and recently used. After a minute hidden or idle the
 * socket closes; the 30s polling fallback keeps the inbox current.
 */
export const REALTIME_IDLE_TIMEOUT_MS = 60_000;
export const REALTIME_TOKEN_TTL_MS = 15 * 60 * 1000;
/** The operator decision allows a token of one hour or less, never longer. */
export const REALTIME_TOKEN_MAX_TTL_MS = 60 * 60 * 1000;

export function shouldHoldRealtimeConnection(input: {
  visible: boolean;
  online: boolean;
  idleForMs: number;
}): boolean {
  return input.visible && input.online && input.idleForMs < REALTIME_IDLE_TIMEOUT_MS;
}
