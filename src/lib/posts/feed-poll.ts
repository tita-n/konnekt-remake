/**
 * Pulse's New posts check is an ETag/304 poll, deliberately not a gateway
 * connection. It runs only while the feed is visible and focused. Failures back
 * off from 45s to five minutes; a successful check returns to the base cadence.
 */
export const FEED_POLL_BASE_MS = 45_000;
export const FEED_POLL_MAX_MS = 5 * 60 * 1000;

export function nextFeedPollDelay(currentMs: number, outcome: "ok" | "failed"): number {
  if (outcome === "ok") return FEED_POLL_BASE_MS;
  return Math.min(FEED_POLL_MAX_MS, Math.max(FEED_POLL_BASE_MS, currentMs * 2));
}

export function feedPollAllowed(input: {
  visible: boolean;
  focused: boolean;
  online: boolean;
  dataSaver: boolean;
}): boolean {
  return input.visible && input.focused && input.online && !input.dataSaver;
}
