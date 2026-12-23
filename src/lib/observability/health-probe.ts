/**
 * Health checks must answer before an external monitor times out. A hung
 * database socket should become an unavailable probe, not a request that
 * keeps the open connection alive indefinitely.
 */
export const HEALTH_PROBE_TIMEOUT_MS = 2_500;

export async function probeWithin<T>(
  probe: () => Promise<T>,
  fallback: T,
  timeoutMs: number = HEALTH_PROBE_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      probe().catch(() => fallback),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
