import "server-only";
import type { PrismaClient } from "@prisma/client";
// MFA is account-level and must work before a tenant is chosen.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { sha256 } from "@/lib/crypto";
import { writeAudit } from "@/lib/audit";
import {
  generateRecoveryCode,
  generateTotpSecret,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
  totpUri,
  verifyTotp,
} from "@/lib/auth/totp";
import { openSecret, sealSecret } from "@/lib/security/secret-box";

/**
 * Origin-bound TOTP for administrators.
 *
 * The secret is sealed at rest. Recovery codes are stored only as hashes,
 * single-use, and regenerated whenever enrolment is confirmed. Nothing here
 * trusts a caller's role: the guard decides who must enrol, this service only
 * proves the second factor for a user id.
 */
export const MFA_ISSUER = "Konnekt";

export interface MfaState {
  enrolled: boolean;
  confirmed: boolean;
  recoveryCodesLeft: number;
}

export type MfaFailure = "not_enrolled" | "unconfirmed" | "invalid" | "locked";

function recoveryHash(userId: string, code: string): string {
  return sha256(`mfa-recovery:${userId}:${normalizeRecoveryCode(code)}`);
}

/** Record that this session just passed the second factor. */
export async function markSessionMfaVerified(sessionId: string): Promise<void> {
  await platformDb.session.update({ where: { id: sessionId }, data: { mfaVerifiedAt: new Date() } });
}

export async function getMfaState(userId: string): Promise<MfaState> {
  const [row, recoveryCodesLeft] = await Promise.all([
    platformDb.adminMfa.findUnique({ where: { userId }, select: { confirmedAt: true } }),
    platformDb.mfaRecoveryCode.count({ where: { userId, usedAt: null } }),
  ]);
  return { enrolled: Boolean(row), confirmed: Boolean(row?.confirmedAt), recoveryCodesLeft };
}

export interface EnrolmentStart {
  secret: string;
  uri: string;
  alreadyConfirmed: boolean;
}

/**
 * Create or resume the pending secret. Resuming keeps a refreshed page from
 * invalidating what the person already typed into their authenticator app.
 */
export async function beginMfaEnrolment(input: { userId: string; email: string }): Promise<EnrolmentStart> {
  const existing = await platformDb.adminMfa.findUnique({
    where: { userId: input.userId },
    select: { secret: true, confirmedAt: true },
  });
  if (existing?.confirmedAt) {
    return { secret: "", uri: "", alreadyConfirmed: true };
  }
  if (existing) {
    const secret = openSecret(existing.secret);
    if (secret) {
      return { secret, uri: totpUri({ secret, account: input.email, issuer: MFA_ISSUER }), alreadyConfirmed: false };
    }
  }
  const secret = generateTotpSecret();
  await platformDb.adminMfa.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, secret: sealSecret(secret), confirmedAt: null },
    update: { secret: sealSecret(secret), confirmedAt: null },
  });
  await platformDb.mfaRecoveryCode.deleteMany({ where: { userId: input.userId, usedAt: null } });
  return { secret, uri: totpUri({ secret, account: input.email, issuer: MFA_ISSUER }), alreadyConfirmed: false };
}

/** Discard an unconfirmed secret so the person can start over. */
export async function cancelMfaEnrolment(userId: string): Promise<void> {
  await platformDb.adminMfa.deleteMany({ where: { userId, confirmedAt: null } });
  await platformDb.mfaRecoveryCode.deleteMany({ where: { userId, usedAt: null } });
}

export type ConfirmEnrolmentResult =
  | { ok: true; recoveryCodes: string[] }
  | { ok: false; reason: MfaFailure };

/**
 * Confirm enrolment with one code from the app and mint the recovery codes.
 * The codes are returned once; only their hashes are stored.
 */
export async function confirmMfaEnrolment(input: {
  userId: string;
  code: string;
  at?: Date;
}): Promise<ConfirmEnrolmentResult> {
  const row = await platformDb.adminMfa.findUnique({
    where: { userId: input.userId },
    select: { secret: true, confirmedAt: true },
  });
  if (!row) return { ok: false, reason: "not_enrolled" };
  if (row.confirmedAt) return { ok: false, reason: "unconfirmed" };
  const secret = openSecret(row.secret);
  if (!secret) return { ok: false, reason: "not_enrolled" };
  if (!verifyTotp(secret, input.code, { at: input.at })) return { ok: false, reason: "invalid" };

  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => generateRecoveryCode());
  const now = new Date();
  await platformDb.$transaction([
    platformDb.adminMfa.update({ where: { userId: input.userId }, data: { confirmedAt: now } }),
    platformDb.mfaRecoveryCode.deleteMany({ where: { userId: input.userId } }),
    platformDb.mfaRecoveryCode.createMany({
      data: codes.map((code) => ({ userId: input.userId, codeHash: recoveryHash(input.userId, code) })),
    }),
  ]);
  await writeAudit({
    actorId: input.userId,
    universityId: null,
    action: "mfa.enrolled",
    targetType: "User",
    targetId: input.userId,
    metadata: { recoveryCodes: codes.length, method: "totp" },
  });
  return { ok: true, recoveryCodes: codes };
}

export type MfaVerifyResult =
  | { ok: true; method: "totp" | "recovery" }
  | { ok: false; reason: MfaFailure };

/**
 * Verify a TOTP code or one unused recovery code. A recovery code is consumed
 * in the same statement that proves it, so two concurrent requests cannot both
 * use it.
 */
export async function verifyMfa(input: {
  userId: string;
  code: string;
  at?: Date;
  allowRecovery?: boolean;
}): Promise<MfaVerifyResult> {
  const row = await platformDb.adminMfa.findUnique({
    where: { userId: input.userId },
    select: { secret: true, confirmedAt: true },
  });
  if (!row) return { ok: false, reason: "not_enrolled" };
  if (!row.confirmedAt) return { ok: false, reason: "unconfirmed" };
  const secret = openSecret(row.secret);
  if (!secret) return { ok: false, reason: "not_enrolled" };

  if (verifyTotp(secret, input.code, { at: input.at })) return { ok: true, method: "totp" };

  if (input.allowRecovery === false) return { ok: false, reason: "invalid" };
  const normalized = normalizeRecoveryCode(input.code);
  if (normalized.length !== 8) return { ok: false, reason: "invalid" };

  const candidates = await platformDb.mfaRecoveryCode.findMany({
    where: { userId: input.userId, usedAt: null },
    select: { id: true, codeHash: true },
  });
  const wanted = recoveryHash(input.userId, normalized);
  for (const candidate of candidates) {
    if (candidate.codeHash !== wanted) continue;
    const consumed = await platformDb.mfaRecoveryCode.updateMany({
      where: { id: candidate.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return consumed.count === 1 ? { ok: true, method: "recovery" } : { ok: false, reason: "invalid" };
  }
  return { ok: false, reason: "invalid" };
}

/**
 * Break-glass reset, reachable only from the guarded admin-recovery workflow.
 * It removes the second factor and every session, then writes one audit row.
 */
export async function resetMfaBreakGlass(
  db: PrismaClient,
  input: { userId: string; reason: string },
): Promise<{ reset: boolean }> {
  const reason = input.reason.trim().slice(0, 300);
  const existing = await db.adminMfa.findUnique({ where: { userId: input.userId }, select: { userId: true } });
  await db.$transaction(async (tx) => {
    await tx.adminMfa.deleteMany({ where: { userId: input.userId } });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId: input.userId } });
    await tx.session.updateMany({
      where: { userId: input.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (existing) {
      await tx.auditLog.create({
        data: {
          actorId: null,
          universityId: null,
          action: "mfa.reset.break_glass",
          targetType: "User",
          targetId: input.userId,
          metadata: { reason },
        },
      });
    }
  });
  return { reset: Boolean(existing) };
}
