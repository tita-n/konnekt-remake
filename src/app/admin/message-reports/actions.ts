"use server";

import { revalidatePath } from "next/cache";
import { requireUniversityRole } from "@/lib/auth/guards";
import { moderateMessageReport } from "@/lib/services/message-moderation";

export interface MessageModerationState {
  error?: string;
  ok?: string;
}

export async function moderateMessageReportAction(
  _previous: MessageModerationState,
  formData: FormData,
): Promise<MessageModerationState> {
  const user = await requireUniversityRole(["UNIVERSITY_ADMIN", "MODERATOR"]);
  const reportId = String(formData.get("reportId") ?? "");
  const decision = formData.get("decision") === "REMOVE" ? "REMOVE" : "KEEP";
  const reason = String(formData.get("reason") ?? "");
  if (!reportId) return { error: "Choose a report." };
  try {
    await moderateMessageReport(user, { reportId, decision, reason });
    revalidatePath("/admin/message-reports");
    return { ok: decision === "REMOVE" ? "Messages removed and report resolved." : "Report resolved; messages kept." };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Couldn't record that decision." };
  }
}
