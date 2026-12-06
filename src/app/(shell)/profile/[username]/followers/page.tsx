import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStudent } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { getStudentProfile } from "@/lib/services/profile";
import { loadSocialViewer } from "@/lib/services/social";
import { listFollowers } from "@/lib/services/follow";
import { FollowList } from "@/components/people/follow-list";

export const metadata: Metadata = { title: "Followers" };
export const dynamic = "force-dynamic";

export default async function FollowersPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const user = await requireStudent(`/profile/${username}/followers`);
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");
  const profile = await getStudentProfile(user.universityId, username);
  if (!profile) notFound();
  if (profile.id !== user.id) {
    const block = await tenantDb(user.universityId).block.findFirst({
      where: {
        OR: [
          { userId: user.id, blockedUserId: profile.id },
          { userId: profile.id, blockedUserId: user.id },
        ],
      },
      select: { id: true },
    });
    if (block) notFound();
  }
  const entries = await listFollowers(viewer, profile.id);
  return (
    <div className="pb-6">
      <header className="glass sticky top-14 z-20 flex h-12 items-center gap-2 border-b border-border px-2">
        <Link
          href={`/profile/${profile.username}`}
          aria-label="Back to profile"
          className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-surface-2"
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-small font-semibold text-fg">Followers</h1>
          <p className="truncate text-tiny text-fg-muted">@{profile.username}</p>
        </div>
      </header>
      <div className="px-3.5 pt-3">
        <FollowList
          entries={entries}
          emptyTitle="No followers yet"
          emptyDescription={`Nobody follows @${profile.username} yet. Follows are one-way and only inside this university.`}
        />
      </div>
    </div>
  );
}
