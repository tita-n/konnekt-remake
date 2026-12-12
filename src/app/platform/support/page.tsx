import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { listSupportCases } from "@/lib/services/support";
import { SupportCaseRow } from "@/components/support/support-case-row";
import { Card } from "@/components/ui/display";

export const metadata: Metadata = { title: "Support" };

export default async function PlatformSupportPage() {
  await requirePlatformAdmin();
  const cases = await listSupportCases();
  const open = cases.filter((row) => row.status === "OPEN" || row.status === "IN_PROGRESS").length;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-h1 text-fg">Support queue</h1>
        <p className="mt-1 text-small text-fg-muted">{open} open across every campus. Newest first.</p>
      </header>
      {cases.length === 0 ? (
        <Card className="p-6 text-center">
          <p className="text-small font-semibold text-fg">Nothing waiting.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {cases.map((row) => (
            <SupportCaseRow key={row.id} mode="platform" supportCase={row} />
          ))}
        </div>
      )}
    </div>
  );
}
