import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, BellOff } from "lucide-react";
import { requireStudent } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { loadSocialViewer } from "@/lib/services/social";
import {
  filterVisibleRows,
  hrefFor,
  markNotificationsRead,
} from "@/lib/notifications/center";

export const metadata: Metadata = { title: "Notification", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function OpenNotificationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireStudent(`/notifications/open/${id}`);
  const viewer = await loadSocialViewer(user);
  if (!viewer) redirect("/notifications");
  const db = tenantDb(viewer.universityId);

  const row = await db.notification.findFirst({
    where: { id, userId: viewer.userId, dismissedAt: null },
    select: {
      id: true,
      kind: true,
      targetType: true,
      targetId: true,
      targetUrl: true,
      createdAt: true,
      readAt: true,
      actor: { select: { id: true } },
    },
  });

  if (!row) {
    return <Unavailable />;
  }

  // Tapping is read, even when the target is gone; the write is idempotent.
  await markNotificationsRead(db, viewer, { ids: [row.id] });
  const [visible] = await filterVisibleRows(db, viewer, [row]);
  if (!visible) return <Unavailable />;

  redirect(row.targetUrl ?? hrefFor(row.targetType, row.targetId));
}

function Unavailable() {
  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-lg flex-col items-center justify-center px-4 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-surface-2 text-fg-muted">
        <BellOff aria-hidden="true" className="size-7" />
      </span>
      <h1 className="mt-4 text-h2 text-fg">This is no longer available</h1>
      <p className="mt-2 text-body text-fg-muted">
        The post, conversation or event behind this notification has been removed or is no longer visible to you.
      </p>
      <Link
        href="/notifications"
        className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-button bg-accent px-4 text-small font-semibold text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Back to notifications
      </Link>
    </main>
  );
}
