import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { landingPath } from "@/lib/auth/landing";
import { beginMfaEnrolment, getMfaState } from "@/lib/services/mfa";
import { mfaRequiredForRoles, safeNextPath } from "@/lib/domain/mfa";
import { MfaEnrolForm } from "@/components/auth/mfa-enrol-form";
import { restartMfaEnrolmentAction } from "@/app/mfa/actions";

export const metadata: Metadata = { title: "Set up two-factor authentication" };

export default async function MfaEnrolPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  const current = await getSession();
  if (!current) redirect("/login?next=%2Fmfa%2Fenrol");
  const { user } = current;
  if (!mfaRequiredForRoles(user.roles, user.universityId)) redirect(landingPath(user));

  const next = safeNextPath(params.next, landingPath(user));
  const state = await getMfaState(user.id);
  if (state.confirmed) redirect(next);

  const enrolment = await beginMfaEnrolment({ userId: user.id, email: user.email });
  const grouped = enrolment.secret.replace(/(.{4})/g, "$1 ").trim();

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center bg-bg px-5 py-12">
      <div className="w-full max-w-md rounded-card border border-border bg-surface p-6">
        <span className="flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent-soft-fg">
          <ShieldCheck aria-hidden="true" className="size-6" />
        </span>
        <h1 className="mt-4 text-h1 text-fg">Protect your admin account</h1>
        <p className="mt-1.5 text-small text-fg-muted">
          Admin tools can suspend students and change access, so they need an authenticator app as well as your
          password.
        </p>

        <ol className="mt-4 space-y-2 text-small text-fg">
          <li>1. Open your authenticator app (Google Authenticator, 1Password, Authy…).</li>
          <li>2. Add an account and enter this key:</li>
        </ol>
        <code className="mt-2 block select-all break-all rounded-input border border-border bg-surface-2 p-3 font-mono text-small text-fg">
          {grouped}
        </code>
        <a
          href={enrolment.uri}
          className="mt-2 inline-flex min-h-11 items-center text-small font-semibold text-accent-ink underline-offset-2 hover:underline"
        >
          Open in my authenticator app instead
        </a>

        <div className="mt-5">
          <MfaEnrolForm next={next} />
        </div>

        <form action={restartMfaEnrolmentAction} className="mt-4">
          <button type="submit" className="text-[0.75rem] font-semibold text-fg-muted underline-offset-2 hover:underline">
            The key doesn&apos;t work — start over
          </button>
        </form>
      </div>
    </main>
  );
}
