import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { describePolicyChange, needsPolicyAcceptance } from "@/lib/domain/policy";
import { acceptPolicyAction } from "@/app/policy/actions";
import { Card } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { accentCssVars } from "@/lib/domain/color";

export const metadata: Metadata = { title: "Policy update" };

export default async function PolicyAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { user } = session;
  const current = user.university.policyVersion;
  const params = await searchParams;

  if (!needsPolicyAcceptance(user.consentPolicyVersion, current)) redirect("/pulse");

  return (
    <main
      style={accentCssVars(user.university.accentColor) as React.CSSProperties}
      className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-4 py-10"
    >
      <Card className="p-5">
        <span className="flex size-11 items-center justify-center rounded-[10px] bg-accent-soft text-accent-soft-fg">
          <ShieldCheck aria-hidden="true" className="size-5" />
        </span>
        <h1 className="mt-4 text-h1 text-fg">One quick confirmation</h1>
        <p className="mt-2 text-small text-fg-muted">
          {user.university.shortName} updated its terms. {describePolicyChange(user.consentPolicyVersion, current)}
        </p>
        <ul className="mt-4 space-y-2 text-small">
          <li>
            <Link href="/legal/terms" target="_blank" className="font-semibold text-accent-ink underline underline-offset-2">
              Terms of Service
            </Link>{" "}
            <span className="text-fg-subtle">(version {current})</span>
          </li>
          <li>
            <Link href="/legal/privacy" target="_blank" className="font-semibold text-accent-ink underline underline-offset-2">
              Privacy Policy
            </Link>
          </li>
          <li>
            <Link href="/legal/community-rules" target="_blank" className="font-semibold text-accent-ink underline underline-offset-2">
              Community Rules
            </Link>
          </li>
        </ul>
        {params.error ? (
          <p role="alert" className="mt-4 rounded-button bg-danger-soft px-3 py-2 text-small text-danger">
            We could not record that just now. Please try again.
          </p>
        ) : null}
        <form action={acceptPolicyAction} className="mt-5">
          <Button type="submit" className="w-full">
            I accept version {current}
          </Button>
        </form>
        <p className="mt-3 text-[0.75rem] text-fg-subtle">
          We store the version you accepted and the date. Nothing else changes, and you can export or delete your
          account from settings at any time.
        </p>
      </Card>
    </main>
  );
}
