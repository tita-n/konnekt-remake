"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { acceptCurrentPolicy } from "@/lib/services/policy";

/**
 * Records acceptance of the campus's current policy version. The version comes
 * from the database inside the service, never from this form.
 */
export async function acceptPolicyAction(): Promise<void> {
  const session = await getSession();
  if (!session) redirect("/login");
  const result = await acceptCurrentPolicy({
    userId: session.user.id,
    universityId: session.user.universityId,
  });
  if (!result.ok) redirect("/policy/accept?error=1");
  redirect("/pulse");
}
