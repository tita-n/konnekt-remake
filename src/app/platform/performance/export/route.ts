import { NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { getPerformanceReport, performanceCsv } from "@/lib/services/performance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  await requirePlatformAdmin();
  const window = new URL(request.url).searchParams.get("window") === "7d" ? "7d" : "24h";
  const rows = await getPerformanceReport(window === "7d" ? 168 : 24);
  return new NextResponse(performanceCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="konnekt-performance-${window}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
