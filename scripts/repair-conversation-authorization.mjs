/**
 * Repair direct messages that became ACTIVE without a policy decision or an
 * explicit acceptance.
 *
 * A pair is left alone when either person follows the other (policy allowed
 * the inbox), when an acceptance audit row exists, or when the recipient has
 * written at least one message (behavioural acceptance). Everything else is
 * moved back to REQUESTED so the recipient can accept, decline or block.
 *
 * Counts only: no names, ids or message bodies are printed. Idempotent because
 * the update removes the row from the candidate set.
 *
 *   node scripts/repair-conversation-authorization.mjs [--dry-run]
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");

async function main() {
  const conversations = await prisma.conversation.findMany({
    where: { type: "DM" },
    select: {
      id: true,
      universityId: true,
      createdById: true,
      members: { select: { id: true, userId: true, state: true } },
    },
  });

  let scanned = 0;
  let candidates = 0;
  let repaired = 0;
  let skippedFollow = 0;
  let skippedAccepted = 0;
  let skippedReplied = 0;

  for (const conversation of conversations) {
    scanned += 1;
    const active = conversation.members.filter((member) => member.state === "ACTIVE");
    if (active.length !== 2) continue;
    const recipient = active.find((member) => member.userId !== conversation.createdById);
    const sender = active.find((member) => member.userId === conversation.createdById);
    if (!recipient || !sender) continue;

    const [follow, accepted, replied] = await Promise.all([
      prisma.follow.findFirst({
        where: {
          universityId: conversation.universityId,
          OR: [
            { followerId: sender.userId, followedId: recipient.userId },
            { followerId: recipient.userId, followedId: sender.userId },
          ],
        },
        select: { id: true },
      }),
      prisma.auditLog.findFirst({
        where: {
          action: "messaging.request_accepted",
          targetType: "Conversation",
          targetId: conversation.id,
        },
        select: { id: true },
      }),
      prisma.message.findFirst({
        where: { conversationId: conversation.id, senderId: recipient.userId },
        select: { id: true },
      }),
    ]);
    if (follow) {
      skippedFollow += 1;
      continue;
    }
    if (accepted) {
      skippedAccepted += 1;
      continue;
    }
    if (replied) {
      skippedReplied += 1;
      continue;
    }

    candidates += 1;
    if (dryRun) continue;
    await prisma.conversationMember.update({
      where: { id: recipient.id },
      data: { state: "REQUESTED", contactApprovedAt: null, joinedAt: new Date() },
    });
    repaired += 1;
  }

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? "dry-run" : "apply",
        scanned,
        candidates,
        repaired,
        skippedFollow,
        skippedAccepted,
        skippedReplied,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "repair failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
