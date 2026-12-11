import { requirePlatformAdmin } from "@/lib/auth/guards";
import { waitlistCsv } from "@/lib/services/platform";

export const dynamic = "force-dynamic";

export async function GET() {
  await requirePlatformAdmin();
  const csv = await waitlistCsv();
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="konnekt-waitlist-${date}.csv"`,
      "cache-control": "no-store",
    },
  });
}
