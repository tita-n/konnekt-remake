import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { listConversations } from "@/lib/services/messaging";
import { MessagingProvider } from "@/components/messaging/messaging-provider";

export const dynamic = "force-dynamic";

export default async function InboxLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStudent("/inbox");
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/onboarding");
  const [chats, requests] = await Promise.all([
    listConversations(viewer, "chats"),
    listConversations(viewer, "requests"),
  ]);
  return (
    <MessagingProvider
      userId={viewer.userId}
      universityId={viewer.universityId}
      initialChats={chats}
      initialRequests={requests}
    >
      {children}
    </MessagingProvider>
  );
}
