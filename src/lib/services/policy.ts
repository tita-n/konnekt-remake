import "server-only";
import { writeAudit } from "@/lib/audit";
// Policy version lives on the platform-owned University row; this is the
// acceptance path, not a tenant read of university data.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";

export interface PolicyAcceptanceResult {
  ok: boolean;
  error?: string;
  version?: string;
}

/**
 * Records that a signed-in user accepted their campus's current policy version.
 * The version is read from the database, not from the form, so a stale page
 * cannot record acceptance of an older text.
 */
export async function acceptCurrentPolicy(input: {
  userId: string;
  universityId: string;
}): Promise<PolicyAcceptanceResult> {
  const university = await platformDb.university.findUnique({
    where: { id: input.universityId },
    select: { policyVersion: true, status: true },
  });
  if (!university || university.status === "OFF") {
    return { ok: false, error: "This campus is not available right now." };
  }

  const db = tenantDb(input.universityId);
  const user = await db.user.findFirst({
    where: { id: input.userId },
    select: { id: true, consentPolicyVersion: true, status: true },
  });
  if (!user) return { ok: false, error: "We could not find your account." };
  if (user.status === "SUSPENDED" || user.status === "DELETED_PENDING") {
    return { ok: false, error: "This account cannot accept a policy right now." };
  }

  await db.user.updateMany({
    where: { id: user.id },
    data: { consentPolicyVersion: university.policyVersion, consentAcceptedAt: new Date() },
  });

  await writeAudit({
    actorId: user.id,
    universityId: input.universityId,
    action: "user.policy_accepted",
    targetType: "User",
    targetId: user.id,
    metadata: { from: user.consentPolicyVersion ?? "none", to: university.policyVersion },
  });

  return { ok: true, version: university.policyVersion };
}
