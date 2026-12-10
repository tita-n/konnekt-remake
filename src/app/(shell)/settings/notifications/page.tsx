import type { Metadata } from "next";
import { requireStudent } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { getNotificationPreferences } from "@/lib/notifications/preferences";
import { pushStatus } from "@/lib/push/subscriptions";
import { SettingsNav } from "@/components/settings/settings-nav";
import { NotificationSettings } from "@/components/settings/notification-settings";

export const metadata: Metadata = { title: "Notification settings" };
export const dynamic = "force-dynamic";

export default async function NotificationSettingsPage() {
  const user = await requireStudent("/settings/notifications");
  const db = tenantDb(user.universityId);
  const [preferences, push] = await Promise.all([
    getNotificationPreferences(db, user.id, user.university.timezone ?? "Africa/Lagos"),
    pushStatus(db, user.id).catch(() => ({ configured: false, devices: 0, publicKey: null })),
  ]);

  return (
    <div>
      <SettingsNav />
      <div className="px-4 pt-5">
        <h1 className="text-h1 text-fg">Notifications</h1>
        <p className="mt-1 text-small text-fg-muted">
          Choose what reaches you, and how. You can change this any time.
        </p>
        <div className="mt-5">
          <NotificationSettings
            preferences={preferences}
            push={push}
            timeZone={user.university.timezone ?? "Africa/Lagos"}
          />
        </div>
      </div>
    </div>
  );
}
