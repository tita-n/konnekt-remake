import { PrismaClient } from "@prisma/client";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * Restore drill: decrypt (optional), restore into a scratch database, and check
 * migrations, required tables and a few data invariants. Writes counts and
 * booleans only, never row contents, and exits non-zero on failure.
 *
 * Env:
 *   RESTORE_DATABASE_URL  scratch database (a Neon branch or local DB)
 *   BACKUP_FILE           the .dump or .dump.age file
 *   RESTORE_AGE_IDENTITY  path to the age private key (required for .age)
 *   RESTORE_RESULT_FILE   default ci/restore-drill.json
 */

const databaseUrl = process.env.RESTORE_DATABASE_URL?.trim();
const backupFile = process.env.BACKUP_FILE?.trim();
const identity = process.env.RESTORE_AGE_IDENTITY?.trim();
const resultFile = process.env.RESTORE_RESULT_FILE?.trim() || "ci/restore-drill.json";
const pgRestoreBin = process.env.PG_RESTORE_BIN?.trim() || "pg_restore";

function run(command: string, args: string[], options: { silent?: boolean } = {}) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (!options.silent && result.status !== 0) {
    console.error(`${command} failed: ${(result.stderr ?? "").split("\n").slice(0, 3).join(" ")}`);
  }
  return result;
}

async function main(): Promise<void> {
  if (!databaseUrl || !backupFile) {
    console.error("restore-drill: RESTORE_DATABASE_URL and BACKUP_FILE are required.");
    process.exitCode = 1;
    return;
  }
  if (!existsSync(backupFile)) {
    console.error("restore-drill: BACKUP_FILE does not exist.");
    process.exitCode = 1;
    return;
  }
  if (backupFile.endsWith(".age") && !identity) {
    console.error("restore-drill: RESTORE_AGE_IDENTITY is required for an encrypted dump.");
    process.exitCode = 1;
    return;
  }

  const manifest = JSON.parse(readFileSync("src/lib/db/migration-manifest.json", "utf8")) as { latest: string };
  const startedAt = new Date();
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];
  const record = (name: string, passed: boolean, detail: string) => {
    checks.push({ name, passed, detail });
    console.log(`${passed ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  };

  const workspace = mkdtempSync(path.join(tmpdir(), "konnekt-restore-"));
  const dumpPath = path.join(workspace, "restore.dump");

  try {
    if (backupFile.endsWith(".age")) {
      const decrypt = run("age", ["--decrypt", "--identity", identity!, "--output", dumpPath, backupFile]);
      record("decrypt dump", decrypt.status === 0, decrypt.status === 0 ? "" : "age could not decrypt the dump");
      if (decrypt.status !== 0) throw new Error("decrypt failed");
    } else {
      copyFileSync(backupFile, dumpPath);
    }

    if (process.env.RESTORE_SKIP_RESTORE === "1") {
      // The workflow restored with a client matching the server major version.
      record("pg_restore", true, "performed by the workflow with the matching client");
    } else {
      const restore = run(pgRestoreBin, [
        "--no-owner",
        "--no-privileges",
        "--exit-on-error",
        "--dbname",
        databaseUrl,
        dumpPath,
      ]);
      record("pg_restore", restore.status === 0, restore.status === 0 ? "" : "pg_restore reported an error");
      if (restore.status !== 0) throw new Error("restore failed");
    }

    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    try {
      await prisma.$queryRaw`SELECT 1`;
      record("database reachable", true, "");

      const migrations = await prisma.$queryRaw<Array<{ migration_name: string }>>`
        SELECT migration_name FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
        ORDER BY finished_at DESC, migration_name DESC LIMIT 1
      `;
      const applied = migrations[0]?.migration_name ?? "none";
      record("migration readiness", applied === manifest.latest, applied === manifest.latest ? "" : `applied ${applied}`);

      const tables = await prisma.$queryRaw<
        Array<{ users: string | null; posts: string | null; communities: string | null }>
      >`
        SELECT to_regclass('public."User"')::text AS users,
               to_regclass('public."Post"')::text AS posts,
               to_regclass('public."Community"')::text AS communities
      `;
      record("required tables", Boolean(tables[0]?.users && tables[0]?.posts && tables[0]?.communities), "");

      const [users, universities, posts, communities, platformAdmins, communitiesWithoutOwner] = await Promise.all([
        prisma.user.count(),
        prisma.university.count(),
        prisma.post.count(),
        prisma.community.count(),
        prisma.roleAssignment.count({ where: { role: "PLATFORM_ADMIN" } }),
        prisma.community.count({ where: { members: { none: { role: "OWNER", status: "ACTIVE" } } } }),
      ]);

      record("at least one university", universities > 0, `count ${universities}`);
      record("at least one platform admin", platformAdmins > 0, `count ${platformAdmins}`);
      record("every community has an active owner", communitiesWithoutOwner === 0, `${communitiesWithoutOwner} without an owner`);
      record(
        "data present",
        users > 0 && posts >= 0 && communities >= 0,
        `users ${users}, posts ${posts}, communities ${communities}`,
      );
    } finally {
      await prisma.$disconnect();
    }
  } catch (error) {
    record("drill completed", false, error instanceof Error ? error.message : "unknown error");
  } finally {
    const passed = checks.length > 0 && checks.every((check) => check.passed);
    const result = {
      ranAt: startedAt.toISOString(),
      passed,
      durationSeconds: Math.round((Date.now() - startedAt.getTime()) / 1000),
      source: backupFile.endsWith(".age") ? "encrypted-daily-dump" : "logical-dump",
      checks,
    };
    writeFileSync(resultFile, `${JSON.stringify(result, null, 2)}\n`);
    console.log(passed ? `Restore drill PASSED in ${result.durationSeconds}s.` : "Restore drill FAILED.");
    process.exitCode = passed ? 0 : 1;
  }
}

main().catch((error) => {
  console.error(`restore-drill failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
