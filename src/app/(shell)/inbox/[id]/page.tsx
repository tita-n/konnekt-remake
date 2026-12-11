import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { getConversationMessages } from "@/lib/services/messaging";
import { ThreadView } from "@/components/messaging/thread-view";
import { tenantDb } from "@/lib/db/tenant";
import { markTargetNotificationsRead } from "@/lib/notifications/center";

export const metadata: Metadata = { title: "Conversation" };
export const dynamic = "force-dynamic";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireStudent(`/inbox/${id}`);
  const viewer = await loadSocialViewer(user);
  if (!viewer) notFound();
  const page = await getConversationMessages(viewer, id).catch(() => null);
  if (!page) notFound();
  await markTargetNotificationsRead(tenantDb(viewer.universityId), viewer, "Conversation", id);
  return (
    <ThreadView
      conversationId={id}
      initialPage={page}
      universityId={viewer.universityId}
      me={{ id: viewer.userId, username: viewer.username, fullName: viewer.fullName, photoUrl: viewer.photoUrl }}
    />
  );
}
