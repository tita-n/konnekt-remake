import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { discoverPeople } from "@/lib/services/follow";
import { PeopleExplorer } from "@/components/people/people-explorer";

export const metadata: Metadata = { title: "Discover people" };
export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const user = await requireStudent("/people");
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");
  const initial = await discoverPeople(viewer, "department");
  return (
    <div className="pb-6">
      <header className="px-3.5 pb-2 pt-4">
        <h1 className="text-h1 text-fg">Discover people</h1>
        <p className="mt-1 text-small text-fg-muted">
          Verified students at your university. Follows are one-way and stay inside {viewer.labels.department ?? "your campus"}.
        </p>
      </header>
      <PeopleExplorer initial={initial} />
    </div>
  );
}
