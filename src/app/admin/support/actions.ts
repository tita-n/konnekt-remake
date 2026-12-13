"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/action-state";
import { requireUniversityRole } from "@/lib/auth/guards";
import { SUPPORT_STATUSES, type SupportStatus } from "@/lib/domain/support";
import { getSupportCaseUniversityId, updateSupportCase } from "@/lib/services/support";

export async function updateUniversitySupportCaseAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUniversityRole(["UNIVERSITY_ADMIN"]);
  const caseId = String(formData.get("caseId") ?? "");
  const status = String(formData.get("status") ?? "") as SupportStatus;
  const notes = String(formData.get("notes") ?? "");
  if (!(SUPPORT_STATUSES as readonly string[]).includes(status)) return { error: "Choose a valid status." };

  const belongsTo = await getSupportCaseUniversityId(caseId);
  if (!belongsTo || belongsTo !== user.universityId) {
    return { error: "That request is not for this university." };
  }
  try {
    await updateSupportCase({
      actorId: user.id,
      universityId: user.universityId,
      caseId,
      status,
      notes,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the update." };
  }
  revalidatePath("/admin/support");
  return { ok: true, message: "Saved." };
}
