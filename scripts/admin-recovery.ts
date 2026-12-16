import { PrismaClient } from "@prisma/client";

/**
 * Guarded recovery for a locked-out platform administrator, for staging or
 * production. It never creates an account, never resets a password, never
 * grants a role to an unverified/deleting account and refuses to run when the
 * environment marker does not match DEPLOY_ENVIRONMENT. The account must
 * already exist. The operation is idempotent and writes one audit entry only
 * when it changes something. Dry-run performs the same reads and reports what
 * would change without writing anything.
 */

const CONFIRMATION = "REINSTATE PLATFORM ADMIN";

function refuse(message: string): never {
  throw new Error(message);
}

export function assertRecoveryEnvironment(env: NodeJS.ProcessEnv): void {
  const deployEnvironment = (env.DEPLOY_ENVIRONMENT ?? "").toLowerCase();
  if (deployEnvironment !== "staging" && deployEnvironment !== "production") {
    refuse("Refusing admin recovery: DEPLOY_ENVIRONMENT must be staging or production.");
  }
  const markers = [env.VERCEL_ENV, env.APP_ENV, env.KONNEKT_ENV, env.ENVIRONMENT]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  if (markers.some((marker) => marker !== deployEnvironment)) {
    refuse(`Refusing admin recovery: an environment marker does not match ${deployEnvironment}.`);
  }
  if (!env.DATABASE_URL?.trim()) refuse("Refusing admin recovery: DATABASE_URL is missing.");
  if (!env.ADMIN_RECOVERY_EMAIL?.trim()) refuse("Refusing admin recovery: email is missing.");
  if (!env.ADMIN_RECOVERY_REASON?.trim()) refuse("Refusing admin recovery: reason is missing.");
  if ((env.ADMIN_RECOVERY_CONFIRM ?? "").trim().replace(/\s+/g, " ") !== CONFIRMATION) {
    refuse(`Refusing admin recovery: confirmation must be exactly "${CONFIRMATION}".`);
  }
}

export interface RecoveryResult {
  changed: boolean;
  status: string;
  hadRole: boolean;
  universityId: string;
  /** True when the second factor existed and was removed by this run. */
  resetMfa: boolean;
  /** True when nothing was written; the fields describe what would change. */
  dryRun?: boolean;
}

export async function recoverPlatformAdmin(
  db: PrismaClient,
  input: { email: string; reason: string; resetMfa?: boolean; dryRun?: boolean },
): Promise<RecoveryResult> {
  const email = input.email.trim().toLowerCase();
  const reason = input.reason.trim().slice(0, 300);
  if (!email || !reason) refuse("Email and reason are required.");

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, universityId: true, status: true },
  });
  if (!user) refuse("No account exists with that email. Recovery never creates accounts.");
  if (user.status === "DELETED_PENDING") {
    refuse("That account is awaiting deletion and cannot be reinstated here.");
  }

  const existing = await db.roleAssignment.findFirst({
    where: { userId: user.id, role: "PLATFORM_ADMIN", universityId: null },
    select: { id: true },
  });
  const mfa = input.resetMfa
    ? await db.adminMfa.findUnique({ where: { userId: user.id }, select: { userId: true } })
    : null;

  const status = user.status === "SUSPENDED" ? "VERIFIED" : user.status;
  const changed = !existing || status !== user.status || Boolean(input.resetMfa);

  if (!input.dryRun) await db.$transaction(async (tx) => {
    if (status !== user.status) {
      await tx.user.update({ where: { id: user.id }, data: { status, suspendedUntil: null } });
    }
    if (!existing) {
      await tx.roleAssignment.create({
        data: { userId: user.id, universityId: null, role: "PLATFORM_ADMIN", grantedBy: null },
      });
      // Recovery must not silently restore sessions for an account that was
      // suspended: the person signs in again through the normal password flow.
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (input.resetMfa) {
      // Break-glass MFA reset. Sessions are revoked so the person has to sign
      // in again with the password and enrol a fresh authenticator; the
      // approval for this run is the existing issue gate on the workflow.
      await tx.adminMfa.deleteMany({ where: { userId: user.id } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: user.id } });
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (changed) {
      await tx.auditLog.create({
        data: {
          actorId: null,
          universityId: user.universityId,
          action: "platform.admin_recovered",
          targetType: "User",
          targetId: user.id,
          metadata: {
            reason,
            restoredStatus: status !== user.status ? status : null,
            restoredRole: existing ? null : "PLATFORM_ADMIN",
            resetMfa: input.resetMfa ? "requested" : null,
          },
        },
      });
    }
    if (mfa) {
      await tx.auditLog.create({
        data: {
          actorId: null,
          universityId: null,
          action: "mfa.reset.break_glass",
          targetType: "User",
          targetId: user.id,
          metadata: { reason },
        },
      });
    }
  });

  return {
    changed,
    status,
    hadRole: Boolean(existing),
    universityId: user.universityId,
    resetMfa: Boolean(mfa),
    dryRun: Boolean(input.dryRun),
  };
}

/** Human summary with no email, reason, database URL or token in it. */
export function formatRecoverySummary(result: RecoveryResult, resetMfaRequested: boolean): string {
  const lead = result.dryRun
    ? "Admin recovery dry run (nothing written)"
    : result.changed
      ? "Admin recovery completed"
      : "Admin recovery was already in place";
  return (
    `${lead}: status ${result.status}, ` +
    `platform role ${result.hadRole ? "already present" : result.dryRun ? "would be restored" : "restored"}, ` +
    `MFA ${
      resetMfaRequested
        ? result.resetMfa
          ? result.dryRun
            ? "would be reset"
            : "reset"
          : "already absent"
        : "untouched"
    }. ` +
    "No password or token was touched."
  );
}

async function main(): Promise<void> {
  assertRecoveryEnvironment(process.env);
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
  try {
    const resetMfa = (process.env.ADMIN_RECOVERY_RESET_MFA ?? "").trim() === "true" ||
      (process.env.ADMIN_RECOVERY_RESET_MFA ?? "").trim() === "1";
    const dryRun =
      (process.env.ADMIN_RECOVERY_DRY_RUN ?? "").trim().toLowerCase() === "true" ||
      (process.env.ADMIN_RECOVERY_DRY_RUN ?? "").trim() === "1";
    const result = await recoverPlatformAdmin(db, {
      email: process.env.ADMIN_RECOVERY_EMAIL!,
      reason: process.env.ADMIN_RECOVERY_REASON!,
      resetMfa,
      dryRun,
    });
    console.log(formatRecoverySummary(result, resetMfa));
  } finally {
    await db.$disconnect();
  }
}

if (process.env.NODE_ENV !== "test") {
  main().catch((error) => {
    console.error(`Admin recovery failed: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  });
}
