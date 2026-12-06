import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { getConversationMessages, getGroupMembers } from "@/lib/services/messaging";
import { ConversationInfo } from "@/components/messaging/conversation-info";

export const metadata: Metadata = { title: "Conversation details" };
export const dynamic = "force-dynamic";

export default async function ConversationInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireStudent(`/inbox/${id}/info`);
  const viewer = await loadSocialViewer(user);
  if (!viewer) notFound();
  const page = await getConversationMessages(viewer, id).catch(() => null);
  if (!page) notFound();
  const members = page.header.type === "GROUP" ? await getGroupMembers(viewer, id).catch(() => page.header.members) : page.header.members;
  return (
    <ConversationInfo
      conversationId={id}
      initialHeader={page.header}
      initialMembers={members}
      meId={viewer.userId}
    />
  );
}
