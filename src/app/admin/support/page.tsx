import type { Metadata } from "next";
import Link from "next/link";
import { requireUniversityRole } from "@/lib/auth/guards";
import { listSupportCases } from "@/lib/services/support";
import { SupportCaseRow } from "@/components/support/support-case-row";
import { Card } from "@/components/ui/display";

export const metadata: Metadata = { title: "Support" };

export default async function UniversitySupportPage() {
  const user = await requireUniversityRole(["UNIVERSITY_ADMIN"]);
  const cases = await listSupportCases({ universityId: user.universityId });
  const open = cases.filter((row) => row.status === "OPEN" || row.status === "IN_PROGRESS").length;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-h1 text-fg">Support requests</h1>
        <p className="mt-1 max-w-2xl text-small text-fg-muted">
          {open} open. Reply to the student from your normal support mailbox; keep internal notes here. Never ask for a
          password, a verification code or an ID photo.
        </p>
        <div className="mt-3 flex flex-wrap gap-3 text-small font-semibold text-accent-ink">
          <Link href="/help" className="hover:underline">
            Student help centre
          </Link>
          <Link href="/safety" className="hover:underline">
            Safety centre
          </Link>
          <Link href="/admin/guide" className="hover:underline">
            Staff guide
          </Link>
        </div>
      </header>
      {cases.length === 0 ? (
        <Card className="p-6 text-center">
          <p className="text-small font-semibold text-fg">No requests yet.</p>
          <p className="mt-1 text-small text-fg-muted">Messages sent from the help centre appear here.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {cases.map((row) => (
            <SupportCaseRow key={row.id} mode="university" supportCase={row} />
          ))}
        </div>
      )}
    </div>
  );
}
