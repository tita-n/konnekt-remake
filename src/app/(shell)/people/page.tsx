import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { discoverPeople, type PeopleCard } from "@/lib/services/follow";
import { retryAfterFromError } from "@/lib/read-limit";
import { PeopleExplorer } from "@/components/people/people-explorer";
import { RateLimitedState } from "@/components/ui/rate-limited";

export const metadata: Metadata = { title: "Discover people" };
export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const user = await requireStudent("/people");
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");
  let initial: PeopleCard[] = [];
  let retryAfter: number | null = null;
  try {
    initial = await discoverPeople(viewer, "department");
  } catch (error) {
    retryAfter = retryAfterFromError(error);
    if (retryAfter === null) throw error;
  }
  return (
    <div className="pb-6">
      <header className="px-3.5 pb-2 pt-4">
        <h1 className="text-h1 text-fg">Discover people</h1>
        <p className="mt-1 text-small text-fg-muted">
          Verified students at your university. Follows are one-way and stay inside {viewer.labels.department ?? "your campus"}.
        </p>
      </header>
      {retryAfter !== null ? (
        <div className="mx-3.5 mt-2 rounded-card border border-border bg-surface">
          <RateLimitedState retryAfter={retryAfter} title="People search is pausing" />
        </div>
      ) : (
        <PeopleExplorer initial={initial} />
      )}
    </div>
  );
}
