import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { findActiveUniversityBySlug } from "@/lib/services/universities";
import { getSignupDraft } from "@/lib/services/signup";
import { guardSignupRoute } from "@/lib/domain/signup-flow";
import { accentCssVars } from "@/lib/domain/color";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignupCodeForm } from "@/components/auth/signup-code-form";
import { Stepper } from "@/components/ui/navigation";
import { maskEmail } from "@/lib/utils";
import { isEmailBudgetExhausted } from "@/lib/email/budget";

export const metadata: Metadata = { title: "Confirm your email" };

export default async function VerifyAccountPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const university = await findActiveUniversityBySlug(slug);
  if (!university) notFound();

  const draft = await getSignupDraft();
  const guard = guardSignupRoute({
    route: "verify",
    slug,
    universityId: university.id,
    draft,
  });
  if (guard.action === "redirect") redirect(guard.to);
  if (!draft?.pendingEmail) redirect(`/signup/${slug}/account`);
  // The provider's daily budget is spent. Say so plainly instead of asking for
  // a code that cannot be sent; the draft stays valid for 24 hours.
  const paused = await isEmailBudgetExhausted();

  return (
    <div style={accentCssVars(university.accentColor) as React.CSSProperties}>
      <div className="mb-6">
        <Stepper compact steps={["Verify", "Account", "Profile"]} current={1} />
      </div>
      <AuthShell
        title="Check your email"
        university={university}
        card
        description={
          paused ? (
            <>
              Verification emails are paused for the rest of today. Your details are saved for{" "}
              <span className="font-semibold text-fg">{maskEmail(draft.pendingEmail)}</span> — come back after midnight
              UTC and we&apos;ll send your code.
            </>
          ) : (
            <>
              We sent a 6-digit code to <span className="font-semibold text-fg">{maskEmail(draft.pendingEmail)}</span>.
              Enter it to finish creating your account.
            </>
          )
        }
        backHref={`/signup/${slug}/account`}
        backLabel="Change details"
      >
        {paused ? (
          <div className="rounded-card border border-border bg-surface-2 p-4 text-small text-fg-muted">
            <p className="font-semibold text-fg">Verification emails are paused until tomorrow.</p>
            <p className="mt-1">
              We send a limited number of emails a day so the service stays reliable. Nothing is lost: your signup
              session lasts 24 hours.
            </p>
            <Link
              href={`/signup/${slug}/account`}
              className="mt-3 inline-flex min-h-11 items-center font-semibold text-accent-ink underline-offset-2 hover:underline"
            >
              Back to your details
            </Link>
          </div>
        ) : (
          <SignupCodeForm />
        )}
        <p className="mt-6 text-center text-small text-fg-muted">
          Wrong email?{" "}
          <Link href={`/signup/${slug}/account`} className="inline-flex min-h-11 items-center px-1 font-semibold text-accent-ink underline-offset-2 hover:underline">
            Go back and edit it
          </Link>
        </p>
      </AuthShell>
    </div>
  );
}
