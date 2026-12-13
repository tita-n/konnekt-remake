import type { Metadata } from "next";
import Link from "next/link";
import { requireUniversityRole } from "@/lib/auth/guards";
import { Card } from "@/components/ui/display";

export const metadata: Metadata = { title: "Staff guide" };

const RULES = [
  "Verify with the evidence the university agreed to. If it is unclear, ask a second reviewer; do not guess.",
  "Never ask anyone for their password, a verification code or a photo of an ID sent over chat or email.",
  "A report is private. Do not tell the reported person who reported them.",
  "Write down the reason for a removal, suspension or ban. The audit trail is permanent.",
  "If someone may be in danger, tell them to contact campus security or emergency services and escalate to the university admin.",
  "You can export only what your role allows. Do not copy student data into personal drives or chats.",
];

export default async function StaffGuidePage() {
  await requireUniversityRole(["UNIVERSITY_ADMIN", "REVIEWER", "MODERATOR"]);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-h1 text-fg">Staff guide</h1>
        <p className="mt-1 max-w-2xl text-small text-fg-muted">
          The short version of how to review, moderate and stay safe. The full runbooks ship with the repository.
        </p>
      </header>
      <Card className="p-4">
        <h2 className="text-h3 text-fg">Six rules that cover most cases</h2>
        <ul className="mt-3 space-y-2 text-small text-fg-muted">
          {RULES.map((rule) => (
            <li key={rule} className="flex gap-2">
              <span aria-hidden="true" className="text-accent-ink">
                ·
              </span>
              <span>{rule}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-4">
        <h2 className="text-h3 text-fg">Where to go next</h2>
        <div className="mt-2 flex flex-wrap gap-4 text-small font-semibold text-accent-ink">
          <Link href="/admin/verification" className="hover:underline">
            Verification queue
          </Link>
          <Link href="/admin/reports" className="hover:underline">
            Reports
          </Link>
          <Link href="/admin/support" className="hover:underline">
            Support requests
          </Link>
          <Link href="/safety" className="hover:underline">
            Student safety centre
          </Link>
        </div>
      </Card>
    </div>
  );
}
