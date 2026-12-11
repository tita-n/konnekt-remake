"use client";

/** Browser helper: JSON fetch with the double-submit CSRF header. */
export function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)konnekt_csrf=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly details?: unknown,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function invalidateCache(): Promise<void> {
  const { purgeAllClientCache } = await import("@/lib/offline/store");
  await purgeAllClientCache().catch(() => undefined);
}

async function parse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    retryAfter?: number;
  } & T;
  if (!response.ok) {
    const header = Number(response.headers.get("retry-after"));
    const retryAfter = Number.isFinite(header) && header > 0 ? Math.ceil(header) : data.retryAfter;
    throw new ApiError(data.error ?? "Something went wrong.", response.status, data.code, data, retryAfter);
  }
  return data;
}

export async function apiPost<T>(url: string, body?: unknown, options?: { idempotencyKey?: string }): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-konnekt-csrf": csrfToken(),
      ...(options?.idempotencyKey ? { "idempotency-key": options.idempotencyKey } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  const result = await parse<T>(response);
  await invalidateCache();
  return result;
}

export async function apiPut<T>(
  url: string,
  body?: unknown,
  options?: { keepalive?: boolean },
): Promise<T> {
  const response = await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "x-konnekt-csrf": csrfToken() },
    body: JSON.stringify(body ?? {}),
    keepalive: options?.keepalive,
  });
  const result = await parse<T>(response);
  await invalidateCache();
  return result;
}

export async function apiPatch<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-konnekt-csrf": csrfToken() },
    body: JSON.stringify(body ?? {}),
  });
  const result = await parse<T>(response);
  await invalidateCache();
  return result;
}

export async function apiDelete<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "DELETE",
    headers: {
      "x-konnekt-csrf": csrfToken(),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await parse<T>(response);
  await invalidateCache();
  return result;
}

export async function apiGet<T>(url: string, init?: RequestInit): Promise<{ data: T; response: Response }> {
  const response = await fetch(url, { ...init, headers: { Accept: "application/json", ...(init?.headers ?? {}) } });
  const data = await parse<T>(response);
  return { data, response };
}
