import type { PrismaClient } from "@prisma/client";

interface SeedMessagingInput {
  universityId: string;
  verifiedId: string;
  levelmateId: string;
  otherLevelId: string;
  otherDeptId: string;
}

const MINUTE = 60_000;

/**
 * Demo inbox content for the UI audit and Playwright. Messages are ordinary
 * rows created through the same tables the app uses; there is no mock API.
 */
export async function seedMessaging(db: PrismaClient, input: SeedMessagingInput): Promise<void> {
  const { universityId } = input;

  async function ensureDm(a: string, b: string, recipientState: "ACTIVE" | "REQUESTED", at: Date) {
    const dmKey = [a, b].sort().join(":");
    const existing = await db.conversation.findFirst({ where: { universityId, dmKey }, select: { id: true } });
    if (existing) return existing.id;
    const conversation = await db.conversation.create({
      data: { universityId, type: "DM", dmKey, lastSeq: 0, createdById: a },
      select: { id: true },
    });
    await db.conversationMember.createMany({
      data: [
        {
          universityId,
          conversationId: conversation.id,
          userId: a,
          role: "OWNER",
          state: "ACTIVE",
          joinedAt: at,
          contactApprovedAt: at,
        },
        {
          universityId,
          conversationId: conversation.id,
          userId: b,
          role: "MEMBER",
          state: recipientState,
          joinedAt: at,
          contactApprovedAt: recipientState === "ACTIVE" ? at : null,
        },
      ],
    });
    return conversation.id;
  }

  async function addMessage(
    conversationId: string,
    senderId: string,
    seq: number,
    body: string,
    at: Date,
    key: string,
  ) {
    await db.message.create({
      data: {
        universityId,
        conversationId,
        senderId,
        seq,
        kind: "TEXT",
        body,
        clientMessageId: `seed:${conversationId}:${key}`,
        createdAt: at,
      },
    });
    await db.conversation.update({
      where: { id: conversationId },
      data: { lastSeq: seq, lastMessageAt: at },
    });
  }

  const now = Date.now();
  const dm = await ensureDm(input.verifiedId, input.levelmateId, "ACTIVE", new Date(now - 6 * MINUTE));
  const dmCount = await db.message.count({ where: { conversationId: dm } });
  if (dmCount === 0) {
    await addMessage(dm, input.levelmateId, 1, "Did you finish the CSC 204 lab report?", new Date(now - 5 * MINUTE), "1");
    await addMessage(dm, input.verifiedId, 2, "Almost. The last query is fighting me.", new Date(now - 4 * MINUTE), "2");
    await addMessage(dm, input.levelmateId, 3, "Send it over, I can look before 9.", new Date(now - 3 * MINUTE), "3");
    await db.conversationMember.updateMany({
      where: { conversationId: dm, userId: input.verifiedId },
      data: { lastReadSeq: 1 },
    });
  }

  const request = await ensureDm(input.otherDeptId, input.verifiedId, "REQUESTED", new Date(now - 40 * MINUTE));
  const requestCount = await db.message.count({ where: { conversationId: request } });
  if (requestCount === 0) {
    await addMessage(
      request,
      input.otherDeptId,
      1,
      "Hi Chinedu, Ngozi from Mechanical. Are you still selling the Arduino kit?",
      new Date(now - 35 * MINUTE),
      "1",
    );
  }

  const group =
    (await db.conversation.findFirst({
      where: { universityId, type: "GROUP", name: "CSC 204 study group" },
      select: { id: true },
    })) ??
    (await db.conversation.create({
      data: {
        universityId,
        type: "GROUP",
        name: "CSC 204 study group",
        createdById: input.verifiedId,
        lastSeq: 0,
      },
      select: { id: true },
    }));
  const groupMembers = await db.conversationMember.count({ where: { conversationId: group.id } });
  if (groupMembers === 0) {
    await db.conversationMember.createMany({
      data: [
        { universityId, conversationId: group.id, userId: input.verifiedId, role: "OWNER", state: "ACTIVE", joinedAt: new Date(now - 3 * 86_400_000), contactApprovedAt: new Date(now - 3 * 86_400_000) },
        { universityId, conversationId: group.id, userId: input.levelmateId, role: "ADMIN", state: "ACTIVE", joinedAt: new Date(now - 3 * 86_400_000), contactApprovedAt: new Date(now - 3 * 86_400_000) },
        { universityId, conversationId: group.id, userId: input.otherLevelId, role: "MEMBER", state: "ACTIVE", joinedAt: new Date(now - 2 * 86_400_000), contactApprovedAt: new Date(now - 2 * 86_400_000) },
      ],
    });
  }
  const groupCount = await db.message.count({ where: { conversationId: group.id } });
  if (groupCount === 0) {
    await addMessage(group.id, input.verifiedId, 1, "Lab 4 is due Friday. Anyone free to compare answers?", new Date(now - 26 * 60 * MINUTE), "1");
    await addMessage(group.id, input.otherLevelId, 2, "I'll be in the library by 4.", new Date(now - 25 * 60 * MINUTE), "2");
    await addMessage(group.id, input.levelmateId, 3, "Same. Bring the ER diagram.", new Date(now - 24 * 60 * MINUTE), "3");
    await db.conversationMember.updateMany({
      where: { conversationId: group.id, userId: input.verifiedId },
      data: { lastReadSeq: 3 },
    });
  }

  const reportCount = await db.messageReport.count({ where: { conversationId: group.id } });
  if (reportCount === 0) {
    const reported = await db.message.findFirst({
      where: { conversationId: group.id, senderId: input.otherLevelId },
      orderBy: { seq: "desc" },
      select: { id: true },
    });
    if (reported) {
      await db.messageReport.create({
        data: {
          universityId,
          conversationId: group.id,
          reporterId: input.verifiedId,
          messageIds: [reported.id],
          reason: "SPAM",
          details: "Demo report for the moderation queue.",
        },
      });
    }
  }
}
