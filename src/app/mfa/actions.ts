"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { mfaRequiredForRoles, safeNextPath } from "@/lib/domain/mfa";
import { cancelMfaEnrolment, confirmMfaEnrolment, markSessionMfaVerified, verifyMfa } from "@/lib/services/mfa";
import { rateLimit } from "@/lib/security/rate-limit";
import { requestContext } from "@/lib/security/request";
import { hashIp } from "@/lib/crypto";
import { writeAudit } from "@/lib/audit";
import type { FormState } from "@/lib/action-state";

async function currentAdmin() {
  const current = await getSession();
  if (!current) redirect("/login?next=%2Fmfa");
  if (!mfaRequiredForRoles(current.user.roles, current.user.universityId)) redirect("/");
  return current;
}

async function allowAttempt(userId: string): Promise<boolean> {
  const context = await requestContext();
  const key = `${userId}:${hashIp(context.ip) ?? "unknown"}`;
  const limit = await rateLimit("mfaVerify", key);
  return limit.success;
}

export async function verifyMfaAction(prev: FormState, formData: FormData): Promise<FormState> {
  void prev;
  const current = await currentAdmin();
  const code = String(formData.get("code") ?? "").trim();
  const next = safeNextPath(String(formData.get("next") ?? ""), "/");
  const stepUp = formData.get("stepUp") === "1";
  if (!code) return { error: "Enter the 6-digit code from your authenticator app, or a recovery code." };

  if (!(await allowAttempt(current.user.id))) {
    await writeAudit({
      actorId: current.user.id,
      universityId: null,
      action: "mfa.verify_failed",
      targetType: "User",
      targetId: current.user.id,
      metadata: { reason: "rate_limited", stepUp },
    }).catch(() => undefined);
    return { error: "Too many attempts. Wait a few minutes and try again." };
  }

  const result = await verifyMfa({ userId: current.user.id, code });
  if (!result.ok) {
    await writeAudit({
      actorId: current.user.id,
      universityId: null,
      action: "mfa.verify_failed",
      targetType: "User",
      targetId: current.user.id,
      metadata: { reason: result.reason, stepUp },
    }).catch(() => undefined);
    return {
      error:
        result.reason === "not_enrolled" || result.reason === "unconfirmed"
          ? "Two-factor setup is incomplete. Start the setup again."
          : "That code is not valid. Check the app, or use one of your recovery codes.",
    };
  }

  await markSessionMfaVerified(current.session.id);
  await writeAudit({
    actorId: current.user.id,
    universityId: null,
    action: "mfa.verified",
    targetType: "User",
    targetId: current.user.id,
    metadata: { method: result.method, stepUp },
  }).catch(() => undefined);
  redirect(next);
}

export async function confirmMfaEnrolmentAction(prev: FormState, formData: FormData): Promise<FormState> {
  void prev;
  const current = await currentAdmin();
  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code from your authenticator app." };

  if (!(await allowAttempt(current.user.id))) {
    return { error: "Too many attempts. Wait a few minutes and try again." };
  }

  const result = await confirmMfaEnrolment({ userId: current.user.id, code });
  if (!result.ok) {
    await writeAudit({
      actorId: current.user.id,
      universityId: null,
      action: "mfa.verify_failed",
      targetType: "User",
      targetId: current.user.id,
      metadata: { reason: result.reason, phase: "enrolment" },
    }).catch(() => undefined);
    return { error: "That code did not match. Check your authenticator app and try the current code." };
  }

  await markSessionMfaVerified(current.session.id);
  return {
    ok: true,
    message: "Two-factor authentication is on.",
    recoveryCodes: result.recoveryCodes,
  };
}

export async function restartMfaEnrolmentAction(): Promise<void> {
  const current = await currentAdmin();
  await cancelMfaEnrolment(current.user.id);
  await writeAudit({
    actorId: current.user.id,
    universityId: null,
    action: "mfa.enrolment_restarted",
    targetType: "User",
    targetId: current.user.id,
  }).catch(() => undefined);
  redirect("/mfa/enrol");
}
