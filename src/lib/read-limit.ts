/**
 * Read-only surfaces may reject a burst with 429. The service layer throws
 * `SocialError` and the browser layer throws `ApiError`; both carry the same
 * shape, so pages and components can recognise the rejection without importing
 * either server-only or client-only modules.
 */
export function retryAfterFromError(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { status?: unknown; retryAfter?: unknown };
  if (candidate.status !== 429) return null;
  const seconds = Number(candidate.retryAfter);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60;
}
