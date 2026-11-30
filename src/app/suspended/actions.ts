"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/security/rate-limit";
import { writeAudit } from "@/lib/audit";
import type { FormState } from "@/lib/action-state";

const schema = z.object({
  message: z.string().trim().min(20, "Write at least 20 characters so the reviewer has context.").max(1500),
});

export async function submitSuspensionAppeal(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await getSession();
  if (!session) return { error: "Sign in to appeal." };
  if (session.user.status !== "SUSPENDED") return { error: "This account is not suspended." };
  const parsed = schema.safeParse({ message: formData.get("message") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const limit = await rateLimit("report", session.user.id);
  if (!limit.success) {
    return { error: `You can send one appeal per day. Try again in ${Math.ceil(limit.resetSeconds / 3600)} hours.` };
  }
  await writeAudit({
    actorId: session.user.id,
    universityId: session.user.universityId,
    action: "student.suspension_appealed",
    targetType: "User",
    targetId: session.user.id,
    metadata: { message: parsed.data.message, status: "OPEN" },
  });
  revalidatePath("/suspended");
  return { ok: true, message: "Appeal sent. A reviewer above the original decision will see it." };
}
