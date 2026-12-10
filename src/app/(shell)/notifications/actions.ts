"use server";

import { revalidatePath } from "next/cache";
import { requireStudent } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { loadSocialViewer } from "@/lib/services/social";
import { rateLimit } from "@/lib/security/rate-limit";
import {
  dismissNotification,
  markNotificationsRead,
  muteCategoryFromRow,
} from "@/lib/notifications/center";
import type { FormState } from "@/lib/action-state";

const empty: FormState = {};

async function viewerOrNull() {
  const user = await requireStudent("/notifications");
  const viewer = await loadSocialViewer(user);
  return viewer;
}

export async function markAllReadAction(): Promise<FormState> {
  const viewer = await viewerOrNull();
  if (!viewer) return { error: "Your student profile isn't ready yet." };
  const limit = await rateLimit("notificationRead", viewer.userId);
  if (!limit.success) return { error: "Give it a moment, then try again." };
  const db = tenantDb(viewer.universityId);
  await markNotificationsRead(db, viewer, { all: true, includeAggregates: true });
  revalidatePath("/notifications");
  return { ok: true, message: "All caught up." };
}

export async function markReadAction(ids: string[]): Promise<FormState> {
  const viewer = await viewerOrNull();
  if (!viewer) return { error: "Your student profile isn't ready yet." };
  const limit = await rateLimit("notificationRead", viewer.userId);
  if (!limit.success) return { error: "Give it a moment, then try again." };
  const db = tenantDb(viewer.universityId);
  await markNotificationsRead(db, viewer, { ids: ids.slice(0, 100) });
  revalidatePath("/notifications");
  return { ok: true };
}

export async function dismissAction(id: string): Promise<FormState> {
  const viewer = await viewerOrNull();
  if (!viewer || !id) return empty;
  const limit = await rateLimit("notificationRead", viewer.userId);
  if (!limit.success) return { error: "Give it a moment, then try again." };
  await dismissNotification(tenantDb(viewer.universityId), viewer, id);
  revalidatePath("/notifications");
  return { ok: true };
}

export async function muteCategoryAction(id: string): Promise<FormState> {
  const viewer = await viewerOrNull();
  if (!viewer || !id) return empty;
  const limit = await rateLimit("notificationRead", viewer.userId);
  if (!limit.success) return { error: "Give it a moment, then try again." };
  const result = await muteCategoryFromRow(tenantDb(viewer.universityId), viewer, id);
  revalidatePath("/notifications");
  revalidatePath("/settings/notifications");
  if (!result.category) return { error: "That notification is no longer available." };
  return { ok: true, message: "You won't get this type again. You can turn it back on in Notifications settings." };
}
