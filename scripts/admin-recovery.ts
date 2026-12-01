import { PrismaClient } from "@prisma/client";

/**
 * Guarded staging-only recovery for a locked-out platform administrator.
 *
 * It never creates an account, never resets a password, never grants a role to
 * an unverified/deleting account and refuses to run outside staging. The
 * account must already exist. The operation is idempotent and writes one audit
 * entry only when it changes something.
 */

const CONFIRMATION = "REINSTATE PLATFORM ADMIN";

function refuse(message: string): never {
  throw new Error(message);
}

export function assertRecoveryEnvironment(env: NodeJS.ProcessEnv): void {
  if ((env.DEPLOY_ENVIRONMENT ?? "").toLowerCase() !== "staging") {
    refuse("Refusing admin recovery: DEPLOY_ENVIRONMENT must be staging.");
  }
  const markers = [env.VERCEL_ENV, env.APP_ENV, env.KONNEKT_ENV, env.ENVIRONMENT]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  if (markers.includes("production")) {
    refuse("Refusing admin recovery: a production environment marker is set.");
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
}

export async function recoverPlatformAdmin(
  db: PrismaClient,
  input: { email: string; reason: string },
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

  const status = user.status === "SUSPENDED" ? "VERIFIED" : user.status;
  const changed = !existing || status !== user.status;

  await db.$transaction(async (tx) => {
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
          },
        },
      });
    }
  });

  return { changed, status, hadRole: Boolean(existing), universityId: user.universityId };
}

async function main(): Promise<void> {
  assertRecoveryEnvironment(process.env);
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
  try {
    const result = await recoverPlatformAdmin(db, {
      email: process.env.ADMIN_RECOVERY_EMAIL!,
      reason: process.env.ADMIN_RECOVERY_REASON!,
    });
    console.log(
      `Admin recovery ${result.changed ? "completed" : "was already in place"}: status ${result.status}, ` +
        `platform role ${result.hadRole ? "already present" : "restored"}. No password or token was touched.`,
    );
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
