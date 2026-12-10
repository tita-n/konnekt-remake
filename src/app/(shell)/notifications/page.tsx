import type { Metadata } from "next";
import { requireStudent } from "@/lib/auth/guards";
import { loadSocialViewer } from "@/lib/services/social";
import { loadNotificationCenter } from "@/lib/notifications/center";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { EmptyState } from "@/components/ui/feedback";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await requireStudent("/notifications");
  const viewer = await loadSocialViewer(user);
  if (!viewer) {
    return (
      <div className="px-3 pt-5">
        <EmptyState
          illustration="notifications"
          title="Finish setting up first"
          description="Choose your department and level, then your notifications appear here."
        />
      </div>
    );
  }
  const page = await loadNotificationCenter(viewer, "all");
  return <NotificationCenter items={page.items} unread={page.unread} />;
}
