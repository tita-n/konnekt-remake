import { NextResponse } from "next/server";
import { hashIp } from "@/lib/crypto";
import { rateLimit } from "@/lib/security/rate-limit";
import { ingestSchema } from "@/lib/perf/rum";
import { flushIfDue, recordRum } from "@/lib/perf/aggregate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function regionFrom(request: Request): string {
  const raw = request.headers.get("x-vercel-id")?.split("::")[0]?.trim().toLowerCase() ?? "";
  return /^[a-z]{3}\d$/.test(raw) ? raw : "unknown";
}

function ipFrom(request: Request): string | null {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    null
  );
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

/**
 * Aggregate-only RUM ingest. Strict schema, no identifiers, no raw event
 * storage. A rejected event is dropped rather than logged.
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (!sameOrigin(request)) return new NextResponse(null, { status: 403 });
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 20_000) return new NextResponse(null, { status: 413 });

  const limit = await rateLimit("perfIngest", hashIp(ipFrom(request)) ?? "anonymous");
  if (!limit.success) {
    return new NextResponse(null, {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, Math.ceil(limit.resetSeconds))) },
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const parsed = ingestSchema.safeParse(body);
  if (!parsed.success) return new NextResponse(null, { status: 422 });

  recordRum(parsed.data.events, new Date(), regionFrom(request));
  flushIfDue();
  return new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
