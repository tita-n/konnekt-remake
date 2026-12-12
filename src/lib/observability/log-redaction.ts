/**
 * Error logs may record an error type and a stable code, never a message,
 * query, request body, email address, token or content. Services use
 * `loggableError` instead of logging the raw error object.
 */
export interface LoggableError {
  name: string;
  code?: string;
}

export function loggableError(error: unknown): LoggableError {
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const name = typeof value.name === "string" && value.name ? value.name : "Error";
    const code = typeof value.code === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(value.code) ? value.code : undefined;
    return code ? { name, code } : { name };
  }
  return { name: typeof error === "string" ? "Error" : "UnknownError" };
}

/** A one-line, redacted log message. */
export function redactedLogLine(prefix: string, error: unknown): string {
  const safe = loggableError(error);
  return `${prefix}: ${safe.name}${safe.code ? ` (${safe.code})` : ""}`;
}
