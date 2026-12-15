import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { landingPath } from "@/lib/auth/landing";
import { getMfaState } from "@/lib/services/mfa";
import { mfaIsFresh, mfaRequiredForRoles, MFA_SESSION_HOURS, safeNextPath } from "@/lib/domain/mfa";
import { MfaVerifyForm } from "@/components/auth/mfa-verify-form";

export const metadata: Metadata = { title: "Verify it's you" };

export default async function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; stepUp?: string }>;
}) {
  const params = await searchParams;
  const current = await getSession();
  if (!current) redirect("/login?next=%2Fmfa");
  const { user, session } = current;
  if (!mfaRequiredForRoles(user.roles, user.universityId)) redirect(landingPath(user));

  const next = safeNextPath(params.next, landingPath(user));
  const stepUp = params.stepUp === "1";

  const state = await getMfaState(user.id);
  if (!state.confirmed) redirect(`/mfa/enrol?next=${encodeURIComponent(next)}`);
  if (!stepUp && mfaIsFresh(session.mfaVerifiedAt, new Date(), MFA_SESSION_HOURS * 60)) redirect(next);

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center bg-bg px-5 py-12">
      <div className="w-full max-w-md rounded-card border border-border bg-surface p-6">
        <span className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent-soft-fg">
          <ShieldCheck aria-hidden="true" className="size-6" />
        </span>
        <h1 className="mt-4 text-h1 text-fg">{stepUp ? "Confirm it's you" : "Two-factor check"}</h1>
        <p className="mt-1.5 text-small text-fg-muted">
          {stepUp
            ? "This action changes access or exposes private material, so it needs a fresh code."
            : "Admin tools need a second factor. Enter the current code from your authenticator app."}
        </p>
        <div className="mt-5">
          <MfaVerifyForm next={next} stepUp={stepUp} />
        </div>
        <p className="mt-5 text-[0.75rem] text-fg-subtle">
          {state.recoveryCodesLeft} recovery code{state.recoveryCodesLeft === 1 ? "" : "s"} left. Codes are single
          use; ask a platform admin for the break-glass reset if you have none.
        </p>
      </div>
    </main>
  );
}
