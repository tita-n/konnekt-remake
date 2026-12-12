"use server";

import { headers } from "next/headers";
import type { FormState } from "@/lib/action-state";
import { getSession } from "@/lib/auth/session";
import { hashIp } from "@/lib/crypto";
import { sendSupportConfirmation } from "@/lib/email";
import { rateLimit } from "@/lib/security/rate-limit";
import { createSupportCase, parseSupportInput } from "@/lib/services/support";

export async function submitSupportAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await getSession();
  const parsed = parseSupportInput({
    email: formData.get("email") ?? session?.user.email ?? "",
    category: formData.get("category"),
    description: formData.get("description"),
  });
  if (!parsed.ok) return { error: parsed.error };

  const requestHeaders = await headers();
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim();
  const identifier = hashIp(forwarded ?? session?.user.id ?? "anonymous") ?? "anonymous";
  const limit = await rateLimit("support", identifier);
  if (!limit.success) {
    return { error: "You have sent several messages already. Please wait a little before sending another." };
  }

  try {
    const created = await createSupportCase({
      userId: session?.user.id ?? null,
      universityId: session?.user.universityId ?? null,
      email: parsed.email,
      category: parsed.category,
      description: parsed.description,
    });
    void sendSupportConfirmation(parsed.email, created.id).catch(() => undefined);
    return { ok: true, message: "We have your message. A person will read it and reply by email.", email: parsed.email };
  } catch {
    return { error: "We could not save that just now. Please try again in a moment." };
  }
}
