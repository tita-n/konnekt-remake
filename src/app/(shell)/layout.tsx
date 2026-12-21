import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { accentCssVars } from "@/lib/domain/color";
import { getTrendingTags } from "@/lib/services/posts";
import { loadSocialViewer } from "@/lib/services/social";
import { viewerCreationWaitState } from "@/lib/services/creation-wait";
import { getOfficialPostingContext } from "@/lib/services/official";
import { unreadInboxTotal } from "@/lib/services/messaging";
import { unreadNotificationCount } from "@/lib/notifications/center";
import { pushStatus } from "@/lib/push/subscriptions";
import { tenantDb } from "@/lib/db/tenant";
import { canAnnounce } from "@/lib/auth/capabilities";
import { needsPolicyAcceptance } from "@/lib/domain/policy";
import { TopBar } from "@/components/app/top-bar";
import { PushOptIn } from "@/components/notifications/push-opt-in";
import { BottomTabBar, DesktopLeftRail, DesktopTrendingRail } from "@/components/app/bottom-tab-bar";
import { InstallPrompt } from "@/components/pwa/pwa-provider";
import { RumReporter } from "@/components/app/rum-reporter";

export default async function ShellLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { user } = session;

  if (user.status === "SUSPENDED") redirect("/suspended");
  if (user.status === "DELETED_PENDING") redirect("/account/deleted");
  if (user.status !== "VERIFIED" && user.status !== "ALUMNI") redirect("/status");
  if (!user.departmentNodeId || !user.level || !user.onboardingCompletedAt) redirect("/onboarding");
  if (needsPolicyAcceptance(user.consentPolicyVersion, user.university.policyVersion)) redirect("/policy/accept");

  const viewer = await loadSocialViewer(user).catch(() => null);
  const trending = viewer ? await getTrendingTags(viewer, "all").catch(() => []) : [];
  const official = viewer ? await getOfficialPostingContext(viewer).catch(() => null) : null;
  const unreadInbox = viewer ? await unreadInboxTotal(viewer).catch(() => 0) : 0;
  const unreadNotifications = viewer
    ? await unreadNotificationCount(tenantDb(user.universityId), viewer).catch(() => 0)
    : 0;
  const push = await pushStatus(tenantDb(user.universityId), user.id).catch(() => ({ configured: false }));
  // Only the people who can actually open /official/compose see the option:
  // university/platform admins and staff assigned to an official account. A
  // bare OFFICIAL or community MODERATOR role is not enough.
  const announce = canAnnounce(user, Boolean(official?.defaultAccountId));
  const createWait = viewer ? viewerCreationWaitState(viewer, "community") : null;
  const createWaitLabel = createWait?.locked ? createWait.message : null;

  return (
    <div style={accentCssVars(user.university.accentColor) as React.CSSProperties} className="min-h-dvh bg-bg">
      <TopBar user={user} university={user.university} unreadNotifications={unreadNotifications} />
      <div className="shell-frame mx-auto w-full max-w-[1160px] px-0 sm:px-4 lg:grid lg:grid-cols-[220px_minmax(0,640px)_280px] lg:justify-center lg:gap-5 lg:pt-2">
        <DesktopLeftRail canAnnounce={announce} unreadInbox={unreadInbox} createWaitLabel={createWaitLabel} />
        <main id="main" className="mx-auto w-full max-w-feed pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:pb-12">
          {children}
        </main>
        <PushOptIn configured={push.configured} />
        <DesktopTrendingRail tags={trending} />
      </div>
      <InstallPrompt />
      <RumReporter />
      <BottomTabBar canAnnounce={announce} unreadInbox={unreadInbox} createWaitLabel={createWaitLabel} />
    </div>
  );
}
