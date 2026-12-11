import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { getEventDetail } from "@/lib/services/events";
import { composerAudiences } from "@/lib/services/posts";
import { advancedAudienceScopes } from "@/lib/services/audience";
import { EventDetail } from "@/components/events/event-detail";
import { tenantDb } from "@/lib/db/tenant";
import { markTargetNotificationsRead } from "@/lib/notifications/center";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: "Event", alternates: { canonical: `/events/${id}` } };
}

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireStudent(`/events/${id}`);
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");
  const detail = await getEventDetail(viewer, id).catch(() => null);
  if (!detail) notFound();
  await markTargetNotificationsRead(tenantDb(viewer.universityId), viewer, "Event", id);

  const [audiences, advanced] = await Promise.all([
    Promise.resolve(composerAudiences(viewer)),
    advancedAudienceScopes(viewer, "post"),
  ]);
  const shareAudiences = [
    ...audiences.map((audience) => ({ id: audience.id, label: audience.label })),
    ...advanced.map((scope) => ({
      id: `advanced:${scope.id}`,
      label: `${scope.label} (levels)`.trim(),
      path: scope.path,
      levels: scope.levels,
    })),
  ];

  return (
    <div className="mx-auto w-full max-w-2xl">
      <EventDetail
        detail={detail}
        currentUser={{ id: viewer.userId, fullName: viewer.fullName, photoUrl: viewer.photoUrl }}
        shareAudiences={shareAudiences}
      />
    </div>
  );
}
