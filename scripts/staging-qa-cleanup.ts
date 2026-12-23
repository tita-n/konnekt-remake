import { PrismaClient } from "@prisma/client";
import { assertStagingQaCleanupEnvironment, cleanupStagingQaFixtures } from "./staging-qa-lib";

async function main(): Promise<void> {
  assertStagingQaCleanupEnvironment(process.env);
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
  try {
    const result = await cleanupStagingQaFixtures(db);
    const { deleted, retained } = result;
    console.log(
      `Staging QA cleanup complete: deleted ${deleted.posts} posts, ${deleted.announcements} announcements, ` +
        `${deleted.officialAccounts} official accounts, ${deleted.events} events, ` +
        `${deleted.communities} communities, ${deleted.users} users, ` +
        `${deleted.academicNodes} academic nodes and ${deleted.universities} universities. ` +
        `Retained ${retained.usersWithAuditHistory} audit-referenced users and ` +
        `${retained.universitiesWithUsers} universities with other users. No values were printed.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(`Staging QA cleanup failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
