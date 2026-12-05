import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { LAST_CAMPUS_COOKIE, validCampusSlug } from "@/lib/auth/campus-cookie";
import { findUniversityBrandingBySlug } from "@/lib/services/universities";
import { landingPath, safeNextPath } from "@/lib/auth/landing";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { accentCssVars } from "@/lib/domain/color";
import { AuthShell } from "@/components/auth/auth-shell";
import { campusStatusCaption } from "@/components/auth/auth-brand";
import { LoginForm } from "@/components/auth/login-form";
import { CheckCircle2 } from "lucide-react";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string; campus?: string }>;
}) {
  const session = await getSession();
  if (session) redirect(landingPath(session.user));
  const params = await searchParams;
  const cookieStore = await cookies();
  const slug = validCampusSlug(params.campus) ?? validCampusSlug(cookieStore.get(LAST_CAMPUS_COOKIE)?.value);
  const brand = slug ? await findUniversityBrandingBySlug(slug) : null;

  return (
    <div style={brand ? (accentCssVars(brand.accentColor) as React.CSSProperties) : undefined}>
      <AuthShell
        title="Welcome back"
        card
        university={brand ?? undefined}
        brandCaption={brand ? campusStatusCaption(brand.status) : undefined}
        description={brand ? `Log in to ${brand.shortName} on Konnekt.` : "Log in to your campus space."}
        backHref="/"
        backLabel="Home"
      >
        {params.reset === "1" ? (
          <div className="mb-4 flex items-start gap-2 rounded-card border border-success/30 bg-success-soft px-3.5 py-3 text-small text-success" role="status">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Your password was changed. Log in with your new password. All other devices were signed out.
          </div>
        ) : null}
        <LoginForm siteKey={turnstileSiteKey()} next={safeNextPath(params.next) ?? undefined} />
        <p className="mt-6 text-center text-small text-fg-muted">
          New to Konnekt?{" "}
          <Link href="/signup" className="inline-flex min-h-11 items-center px-1 font-semibold text-accent-ink underline-offset-2 hover:underline">
            Get started
          </Link>
        </p>
      </AuthShell>
    </div>
  );
}
