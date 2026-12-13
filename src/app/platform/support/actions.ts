"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/action-state";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { SUPPORT_STATUSES, type SupportStatus } from "@/lib/domain/support";
import { updateSupportCase } from "@/lib/services/support";

export async function updatePlatformSupportCaseAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const caseId = String(formData.get("caseId") ?? "");
  const status = String(formData.get("status") ?? "") as SupportStatus;
  const notes = String(formData.get("notes") ?? "");
  if (!(SUPPORT_STATUSES as readonly string[]).includes(status)) return { error: "Choose a valid status." };
  try {
    await updateSupportCase({ actorId: admin.id, universityId: admin.universityId, caseId, status, notes });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the update." };
  }
  revalidatePath("/platform/support");
  return { ok: true, message: "Saved." };
}
