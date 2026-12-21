import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { feedFiltersFor, parseFeedFilter } from "@/lib/domain/posts";
import { getContinueDraft, getFeed, getTrendingTags } from "@/lib/services/posts";
import { loadSocialViewer } from "@/lib/services/social";
import { listEvents } from "@/lib/services/events";
import { getAnnouncementBanners } from "@/lib/services/announcements";
import { PulseFeed } from "@/components/pulse/feed";
import { PulseEventModules } from "@/components/pulse/event-modules";

export const metadata: Metadata = { title: "Pulse" };
export const dynamic = "force-dynamic";

export default async function PulsePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const user = await requireStudent("/pulse");
  const params = await searchParams;
  const initialFilter = parseFeedFilter(params.filter);
  return (
    <Suspense fallback={<PulseSkeleton />}>
      <PulseContent user={user} initialFilter={initialFilter} />
    </Suspense>
  );
}

function PulseSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading Pulse">
      <div className="h-28 animate-pulse rounded-card bg-surface" />
      <div className="mt-3 space-y-3">
        {[0, 1, 2].map((row) => (
          <div key={row} className="h-40 animate-pulse rounded-card bg-surface" />
        ))}
      </div>
    </div>
  );
}

async function PulseContent({
  user,
  initialFilter,
}: {
  user: Awaited<ReturnType<typeof requireStudent>>;
  initialFilter: ReturnType<typeof parseFeedFilter>;
}) {
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");

  const [feed, trending, events, banners, continueDraft] = await Promise.all([
    getFeed(viewer, initialFilter),
    getTrendingTags(viewer, initialFilter),
    listEvents(viewer, { tab: "for-you", limit: 4 }).catch(() => null),
    getAnnouncementBanners(viewer).catch(() => ({ critical: null, official: null })),
    getContinueDraft(viewer).catch(() => null),
  ]);
  const upcoming = events?.events.find((event) => !event.ended && !event.live) ?? events?.events[0] ?? null;

  const filters = feedFiltersFor({
    labels: viewer.labels,
    hasCollege: Boolean(viewer.lineage.college),
    hasFaculty: Boolean(viewer.lineage.faculty),
  });

  return (
    <>
      <PulseEventModules
        banners={banners}
        happeningNow={events?.happeningNow ?? []}
        upcoming={upcoming}
        viewerState={events?.viewer ?? {}}
      />
      <PulseFeed
        viewerId={viewer.userId}
        universityId={viewer.universityId}
        scopeVersion={user.scopeVersion}
        initialFeed={feed}
        initialTrending={trending}
        initialFilter={initialFilter}
        filters={filters}
        continueDraft={continueDraft}
      />
    </>
  );
}
