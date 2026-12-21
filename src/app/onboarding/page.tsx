import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { listDepartmentChoices } from "@/lib/services/academic";
import { INTEREST_CATALOG } from "@/lib/domain/interests";
import { accentCssVars } from "@/lib/domain/color";
import { OnboardingWizard } from "@/components/student/onboarding-wizard";
import { Wordmark } from "@/components/brand/logo";
import { AuthBrand } from "@/components/auth/auth-brand";
import { sessionCreationWaitState } from "@/lib/services/creation-wait";

export const metadata: Metadata = { title: "Finish your profile" };

export default async function OnboardingPage() {
  const session = await getSession();
  if (!session) redirect("/login?next=/onboarding");
  const { user } = session;
  if (user.status === "SUSPENDED") redirect("/suspended");
  if (user.status === "DELETED_PENDING") redirect("/account/deleted");
  if (
    (user.status === "VERIFIED" || user.status === "ALUMNI") &&
    user.departmentNodeId &&
    user.level &&
    user.onboardingCompletedAt
  ) {
    redirect("/pulse");
  }

  const departments = await listDepartmentChoices(user.universityId);
  const communityWait = sessionCreationWaitState(user, user.university, "community");
  const style = accentCssVars(user.university.accentColor) as React.CSSProperties;

  return (
    <div style={style} className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-20 mx-auto flex w-full max-w-lg items-center justify-between border-b border-border/60 glass px-5 py-3 sm:py-4">
        <Wordmark className="text-[1.0625rem] sm:text-[1.125rem]" />
        {/* The university is already known on this screen, so it wears its own
            brand — the same rule the sign-up frames follow after the choice. */}
        <AuthBrand
          university={{
            name: user.university.name,
            shortName: user.university.shortName,
            logoUrl: user.university.logoUrl,
          }}
        />
      </header>
      <main id="main" className="mx-auto w-full max-w-lg px-5 pb-12 pt-6">
        <OnboardingWizard
          departments={departments}
          interests={[...INTEREST_CATALOG]}
          labels={user.university.labels as { college?: string; faculty?: string; department?: string }}
          canCreateCommunity={!communityWait.locked}
          communityWaitMessage={communityWait.message}
          initial={{
            bio: user.bio ?? "",
            departmentId: user.departmentNodeId ?? "",
            level: user.level ?? null,
            isPostgraduate: user.isPostgraduate,
            interests: user.interests,
            photoUrl: user.photoUrl,
            fullName: user.fullName,
          }}
        />
      </main>
    </div>
  );
}
