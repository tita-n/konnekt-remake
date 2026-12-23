import { PrismaClient } from "@prisma/client";
import { assertStagingQaFixtureEnvironment, createStagingQaFixtures } from "./staging-qa-lib";

async function main(): Promise<void> {
  assertStagingQaFixtureEnvironment(process.env);
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
  try {
    const result = await createStagingQaFixtures(db, {
      password: process.env.STAGING_QA_PASSWORD!,
      totpSecret: process.env.STAGING_QA_TOTP_SECRET!,
      authSecret: process.env.AUTH_SECRET!,
    });
    const counts = result.counts;
    console.log(
      `Staging QA fixtures ready: ${counts.students} students, ${counts.reviewer} reviewer, ` +
        `${counts.moderator} moderator, ${counts.officer} College 1 officer, ` +
        `${counts.universityAdmin} university admin with TOTP, ${counts.communities} communities, ` +
        `${counts.officialAccounts} official account, ${counts.announcements} announcements, ` +
        `${counts.events} events (${counts.eventRsvps} RSVPs), ${counts.posts} posts. ` +
        `Credentials and TOTP secrets were not printed.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(`Staging QA fixtures failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
