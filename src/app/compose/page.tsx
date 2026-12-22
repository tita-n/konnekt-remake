import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { composerAudiences, getDraftForContext, listDrafts } from "@/lib/services/posts";
import { listCommunityOptions } from "@/lib/services/communities";
import { loadSocialViewer } from "@/lib/services/social";
import { advancedAudienceScopes } from "@/lib/services/audience";
import { Composer } from "@/components/pulse/composer";

export const metadata: Metadata = { title: "Create" };
export const dynamic = "force-dynamic";

export default async function ComposePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; draft?: string }>;
}) {
  const user = await requireStudent("/compose");
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");
  const params = await searchParams;
  const type = params.type === "question" ? "QUESTION" : params.type === "poll" ? "POLL" : "POST";
  const [draft, communityOptions, advancedScopes] = await Promise.all([
    params.draft
      ? listDrafts(viewer).then((items) => items.find((item) => item.id === params.draft) ?? null)
      : getDraftForContext(viewer, type.toLowerCase()),
    listCommunityOptions(viewer),
    advancedAudienceScopes(viewer),
  ]);

  return (
    <Composer
      viewer={{
        id: viewer.userId,
        universityName: viewer.universityName,
        fullName: viewer.fullName,
        username: viewer.username,
        photoUrl: viewer.photoUrl,
        level: viewer.level,
        departmentName: viewer.lineage.department ?? viewer.labels.department,
      }}
      audiences={composerAudiences(
        viewer,
        communityOptions.map((community) => ({
          id: community.id,
          name: community.name,
          iconUrl: community.iconUrl,
          rules: community.rules,
        })),
      )}
      advancedScopes={advancedScopes}
      initialType={type}
      initialDraft={draft}
    />
  );
}
