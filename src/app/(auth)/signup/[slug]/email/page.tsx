import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { findActiveUniversityBySlug } from "@/lib/services/universities";
import { accentCssVars } from "@/lib/domain/color";
import { AuthShell } from "@/components/auth/auth-shell";
import { StudentEmailForm } from "@/components/auth/student-email-form";
import { Stepper } from "@/components/ui/navigation";

export const metadata: Metadata = { title: "Verify with your student email" };

export default async function StudentEmailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const university = await findActiveUniversityBySlug(slug);
  if (!university) notFound();
  if (university.studentEmailDomains.length === 0) redirect(`/signup/${slug}`);

  return (
    <div style={accentCssVars(university.accentColor) as React.CSSProperties}>
      <div className="mb-6">
        <Stepper compact steps={["Verify", "Account", "Profile"]} current={0} />
      </div>
      <AuthShell
        title="Use your student email"
        university={university}
        estimate="About a minute, plus the code that lands in your inbox"
        description="Use your university email, or choose ID card instead. If you can open your campus inbox, we'll send a 6-digit code there; no document review and no waiting."
        backHref={`/signup/${slug}`}
        backLabel={`Change ${university.shortName}`}
      >
        <StudentEmailForm slug={slug} shortName={university.shortName} domains={university.studentEmailDomains} />
      </AuthShell>
    </div>
  );
}
