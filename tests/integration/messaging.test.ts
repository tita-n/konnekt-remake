import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import type { SocialViewer } from "@/lib/services/social";
import {
  acceptRequest,
  createGroup,
  deleteMessage,
  getConversationMessages,
  getConversationPhoto,
  getMessageMedia,
  listConversations,
  markRead,
  reportMessages,
  searchConversationMessages,
  sendMessage,
  startDirectConversation,
  toggleReaction,
} from "@/lib/services/messaging";
import type { SessionUser } from "@/lib/auth/session";
import { getInboxSync } from "@/lib/services/inbox-sync";
import {
  getMessageReportDetail,
  listMessageReports,
  moderateMessageReport,
} from "@/lib/services/message-moderation";
import { pointerRecipients } from "@/lib/services/messaging";
import { requestAccountDeletion } from "@/lib/services/verification";
import { toggleBlock } from "@/lib/services/moderation";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let otherUniversityId = "";
let departmentId = "";
let collegeId = "";
const users = new Map<string, string>();
const viewers = new Map<string, SocialViewer>();

async function makeUniversity(prefix: string): Promise<string> {
  const row = await platformDb.university.create({
    data: {
      name: `Messaging ${prefix} ${suffix}`,
      shortName: `MS${prefix.toUpperCase()}`,
      slug: `messaging-${prefix}-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`${prefix}-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  return row.id;
}

async function makeViewer(userId: string, username: string, uid: string): Promise<SocialViewer> {
  return {
    userId,
    universityId: uid,
    studentPath: buildStudentPath({
      universityId: uid,
      college: { id: collegeId, name: "College of Computing" },
      faculty: null,
      department: { id: departmentId, name: "Software Engineering" },
      level: 300,
    }),
    departmentId,
    level: 300,
    username,
    fullName: `Messaging ${username}`,
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: "College of Computing", faculty: null, department: "Software Engineering" },
    accountAgeHours: 72,
    interests: ["Coding"],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
}

async function ensureActive(viewer: SocialViewer, conversationId: string): Promise<void> {
  const chats = await listConversations(viewer, "chats");
  if (chats.some((row) => row.id === conversationId)) return;
  const requests = await listConversations(viewer, "requests");
  if (requests.some((row) => row.id === conversationId)) await acceptRequest(viewer, conversationId);
}

async function expectUnavailable(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject({ status: 404, code: "not_available" });
}

beforeAll(async () => {
  universityId = await makeUniversity("a");
  otherUniversityId = await makeUniversity("b");
  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: { universityId, type: "COLLEGE", name: "College of Computing", slug: `m-college-${suffix}` },
    select: { id: true },
  });
  collegeId = college.id;
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `m-dept-${suffix}`,
      parentId: collegeId,
      path: `/college/m-dept-${suffix}`,
    },
    select: { id: true },
  });
  departmentId = department.id;
  const base = {
    passwordHash: "not-a-real-hash",
    emailVerified: true,
    status: "VERIFIED" as const,
    consentPolicyVersion: "2026-01-01",
    consentAcceptedAt: new Date(),
    departmentNodeId: departmentId,
    level: 300,
    onboardingCompletedAt: new Date(),
    verifiedAt: new Date(),
  };
  for (const name of ["alice", "bob", "carol", "dave", "erin", "frank", "grace", "heidi", "ivan", "judy", "mallory"]) {
    const row = await db.user.create({
      data: {
        ...base,
        universityId,
        email: `msg-${name}-${suffix}@a-${suffix}.edu.ng`,
        username: `msg${name}${suffix}`.slice(0, 30),
        fullName: `Msg ${name}`,
      },
      select: { id: true },
    });
    users.set(name, row.id);
    viewers.set(name, await makeViewer(row.id, `msg${name}${suffix}`.slice(0, 30), universityId));
  }
  const outsider = await platformDb.user.create({
    data: {
      ...base,
      universityId: otherUniversityId,
      email: `msg-eve-${suffix}@b-${suffix}.edu.ng`,
      username: `msgeve${suffix}`.slice(0, 30),
      fullName: "Msg eve",
    },
    select: { id: true },
  });
  users.set("eve", outsider.id);
  viewers.set("eve", await makeViewer(outsider.id, `msgeve${suffix}`.slice(0, 30), otherUniversityId));
});

beforeEach(() => {
  __resetMemoryRateLimits();
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("conversations and messages", () => {
  it("starts a first-contact DM as a request and opens it after acceptance", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    const requests = await listConversations(bob, "requests");
    expect(requests.map((row) => row.id)).toContain(conversationId);
    expect(await listConversations(bob, "chats")).not.toContainEqual(
      expect.objectContaining({ id: conversationId }),
    );
    await sendMessage(alice, conversationId, {
      body: `first contact ${suffix}`,
      clientMessageId: `first-${suffix}`,
    });
    const preview = (await listConversations(bob, "requests")).find((row) => row.id === conversationId);
    expect(preview?.snippet).toContain("first contact");
    await acceptRequest(bob, conversationId);
    expect((await listConversations(bob, "chats")).map((row) => row.id)).toContain(conversationId);
  });

  it("keeps sequence numbers unique and ordered under concurrent sends and replays idempotently", async () => {
    const alice = viewers.get("alice")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await startDirectConversation(alice, carol.username);
    await ensureActive(carol, conversationId);
    await sendMessage(alice, conversationId, { body: "opening", clientMessageId: `open-${suffix}` });
    const sends = [];
    for (let index = 0; index < 2; index += 1) {
      sends.push(
        sendMessage(alice, conversationId, {
          body: `alice ${index} ${suffix}`,
          clientMessageId: `alice-${index}-${suffix}`,
        }),
        sendMessage(carol, conversationId, {
          body: `carol ${index} ${suffix}`,
          clientMessageId: `carol-${index}-${suffix}`,
        }),
      );
    }
    await Promise.all(sends);
    const page = await getConversationMessages(alice, conversationId);
    const seqs = page.messages.map((message) => message.seq);
    expect(seqs).toEqual(Array.from({ length: seqs.length }, (_, index) => index + 1));
    expect(new Set(seqs).size).toBe(seqs.length);

    const replay = await sendMessage(alice, conversationId, {
      body: "a different body",
      clientMessageId: `alice-0-${suffix}`,
    });
    expect(replay.body).toBe(`alice 0 ${suffix}`);
  });

  it("fills a client gap with messages after the stored seq", async () => {
    const alice = viewers.get("alice")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await startDirectConversation(alice, carol.username);
    await ensureActive(carol, conversationId);
    const base = (await getConversationMessages(alice, conversationId)).header.lastSeq;
    for (let index = 0; index < 3; index += 1) {
      await sendMessage(alice, conversationId, {
        body: `delta ${index} ${suffix}`,
        clientMessageId: `delta-${index}-${suffix}`,
      });
    }
    const tail = await getConversationMessages(alice, conversationId, null, base + 1);
    expect(tail.messages.map((row) => row.seq)).toEqual([base + 2, base + 3]);
    expect(tail.hasMore).toBe(false);
    expect((await getConversationMessages(alice, conversationId, null, base + 3)).messages).toEqual([]);
  });

  it("paces senders in a group over ten active members", async () => {
    const alice = viewers.get("alice")!;
    const others = ["bob", "carol", "dave", "erin", "frank", "grace", "heidi", "ivan", "judy", "mallory"];
    const { conversationId } = await createGroup(alice, {
      name: `Busy group ${suffix}`,
      memberUsernames: others.map((name) => viewers.get(name)!.username),
    });
    const db = tenantDb(universityId);
    await db.conversationMember.updateMany({
      where: { conversationId, userId: { not: alice.userId } },
      data: { state: "ACTIVE" },
    });
    const first = await sendMessage(alice, conversationId, {
      body: `first paced ${suffix}`,
      clientMessageId: `paced-1-${suffix}`,
    });
    await expect(
      sendMessage(alice, conversationId, {
        body: `too soon ${suffix}`,
        clientMessageId: `paced-2-${suffix}`,
      }),
    ).rejects.toMatchObject({ status: 429, code: "send_cooldown" });

    await db.message.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 3_000) } });
    await expect(
      sendMessage(alice, conversationId, {
        body: `after pause ${suffix}`,
        clientMessageId: `paced-3-${suffix}`,
      }),
    ).resolves.toMatchObject({ body: `after pause ${suffix}` });
  });

  it("never exposes another member's read cursor in a group", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await createGroup(alice, {
      name: `No receipts ${suffix}`,
      memberUsernames: [bob.username, carol.username],
    });
    const db = tenantDb(universityId);
    await db.conversationMember.updateMany({
      where: { conversationId, userId: { in: [bob.userId, carol.userId] } },
      data: { state: "ACTIVE" },
    });
    const message = await sendMessage(alice, conversationId, {
      body: `group read ${suffix}`,
      clientMessageId: `group-read-${suffix}`,
    });
    await markRead(bob, conversationId, message.seq);

    const aliceView = await getConversationMessages(alice, conversationId);
    expect(aliceView.header.members.find((member) => member.userId === bob.userId)?.lastReadSeq).toBe(0);
    expect(aliceView.header.members.find((member) => member.userId === alice.userId)?.lastReadSeq).toBeGreaterThan(0);
    const bobView = await getConversationMessages(bob, conversationId);
    expect(bobView.header.viewer.lastReadSeq).toBe(message.seq);
  });

  it("gives every unauthorized caller the identical not-available response", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const carol = viewers.get("carol")!;
    const dave = viewers.get("dave")!;
    const eve = viewers.get("eve")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    await ensureActive(bob, conversationId);
    const sent = await sendMessage(alice, conversationId, {
      body: "private",
      clientMessageId: `private-${suffix}`,
    });

    for (const outsider of [carol, eve]) {
      const fake = "cnot-a-real-conversation";
      for (const id of [conversationId, fake]) {
        await expectUnavailable(getConversationMessages(outsider, id));
        await expectUnavailable(
          sendMessage(outsider, id, { body: "hi", clientMessageId: `x-${suffix}-${id}` }),
        );
        await expectUnavailable(markRead(outsider, id, 1));
        await expectUnavailable(toggleReaction(outsider, sent.id, "👍"));
        await expectUnavailable(reportMessages(outsider, id, [sent.id], "SPAM"));
        await expectUnavailable(getMessageMedia(outsider, sent.id));
        await expectUnavailable(getConversationPhoto(outsider, id));
        await expectUnavailable(searchConversationMessages(outsider, id, "private"));
      }
    }

    await toggleBlock(alice, dave.username);
    await expectUnavailable(getConversationMessages(dave, "anything"));
    await toggleBlock(alice, dave.username);

    // A blocked DM pair is unavailable to both members until the block lifts.
    await toggleBlock(alice, bob.username);
    await expectUnavailable(getConversationMessages(bob, conversationId));
    await expectUnavailable(
      sendMessage(bob, conversationId, { body: "blocked", clientMessageId: `blocked-${suffix}` }),
    );
    await toggleBlock(alice, bob.username);
    expect((await getConversationMessages(bob, conversationId)).messages.length).toBeGreaterThan(0);
  });

  it("hides a blocked DM from both inboxes and recovers it when the block is removed", async () => {
    const alice = viewers.get("alice")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await startDirectConversation(alice, carol.username);
    await ensureActive(carol, conversationId);
    expect((await listConversations(alice, "chats")).map((row) => row.id)).toContain(conversationId);
    await toggleBlock(alice, carol.username);
    expect((await listConversations(alice, "chats")).map((row) => row.id)).not.toContain(conversationId);
    expect((await listConversations(carol, "chats")).map((row) => row.id)).not.toContain(conversationId);
    await toggleBlock(alice, carol.username);
    expect((await listConversations(carol, "chats")).map((row) => row.id)).toContain(conversationId);
  });

  it("creates a group with direct members and invites, and keeps exactly one owner", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await createGroup(alice, {
      name: `Study group ${suffix}`,
      memberUsernames: [bob.username, carol.username],
    });
    const db = tenantDb(universityId);
    const members = await db.conversationMember.findMany({ where: { conversationId } });
    expect(members.filter((row) => row.role === "OWNER")).toHaveLength(1);
    expect(members.find((row) => row.userId === users.get("bob"))?.state).toBe("INVITED");
    await db.conversationMember.update({
      where: { conversationId_userId: { conversationId, userId: users.get("bob")! } },
      data: { state: "ACTIVE" },
    });

    const { transferOwnership } = await import("@/lib/services/messaging");
    await transferOwnership(alice, conversationId, users.get("bob")!);
    const after = await db.conversationMember.findMany({ where: { conversationId, role: "OWNER", state: "ACTIVE" } });
    expect(after).toHaveLength(1);
    expect(after[0]!.userId).toBe(users.get("bob"));

    await expect(
      db.conversationMember.update({ where: { id: after[0]!.id }, data: { role: "MEMBER" } }),
    ).rejects.toThrow(/must keep at least one owner/i);
  });

  it("stores only the reported message ids in a message report", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    await ensureActive(bob, conversationId);
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const message = await sendMessage(alice, conversationId, {
        body: `reportable ${index} ${suffix}`,
        clientMessageId: `report-${index}-${suffix}`,
      });
      ids.push(message.id);
    }
    const report = await reportMessages(bob, conversationId, [ids[1]!, ids[2]!], "HARASSMENT", "details");
    const row = await tenantDb(universityId).messageReport.findFirst({ where: { id: report.id } });
    expect(row?.messageIds.sort()).toEqual([ids[1], ids[2]].sort());
  });

  it("erases a deleted-for-everyone body and image while leaving a tombstone", async () => {
    const alice = viewers.get("alice")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await startDirectConversation(alice, carol.username);
    await ensureActive(carol, conversationId);
    const text = await sendMessage(alice, conversationId, {
      body: `erase me ${suffix}`,
      clientMessageId: `erase-text-${suffix}`,
    });
    const image = await sendMessage(alice, conversationId, {
      kind: "IMAGE",
      mediaPublicId: `konnekt/messages/${suffix}`,
      clientMessageId: `erase-image-${suffix}`,
    });
    await deleteMessage(alice, text.id, "all");
    await deleteMessage(alice, image.id, "all");
    const page = await getConversationMessages(carol, conversationId);
    const erasedText = page.messages.find((message) => message.id === text.id);
    const erasedImage = page.messages.find((message) => message.id === image.id);
    expect(erasedText?.body).toBe("Message deleted");
    expect(erasedImage?.mediaUrl).toBeNull();
    const stored = await tenantDb(universityId).message.findMany({ where: { id: { in: [text.id, image.id] } } });
    expect(stored.every((row) => row.body === null && row.mediaPublicId === null)).toBe(true);
  });

  it("hides delete-for-me only from the requester", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    await ensureActive(bob, conversationId);
    const message = await sendMessage(alice, conversationId, {
      body: `for me only ${suffix}`,
      clientMessageId: `me-only-${suffix}`,
    });
    await deleteMessage(bob, message.id, "me");
    const bobPage = await getConversationMessages(bob, conversationId);
    const alicePage = await getConversationMessages(alice, conversationId);
    expect(bobPage.messages.find((row) => row.id === message.id)?.body).toBeNull();
    expect(alicePage.messages.find((row) => row.id === message.id)?.body).toBe(`for me only ${suffix}`);
  });

  it("removes a member's access to future messages", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const carol = viewers.get("carol")!;
    const { conversationId } = await createGroup(alice, {
      name: `Removal ${suffix}`,
      memberUsernames: [bob.username, carol.username],
    });
    const db = tenantDb(universityId);
    await db.conversationMember.update({
      where: { conversationId_userId: { conversationId, userId: users.get("carol")! } },
      data: { state: "ACTIVE" },
    });
    await sendMessage(alice, conversationId, { body: "before removal", clientMessageId: `before-${suffix}` });
    const { removeGroupMember } = await import("@/lib/services/messaging");
    await removeGroupMember(alice, conversationId, users.get("carol")!);
    await expectUnavailable(getConversationMessages(carol, conversationId));
    await expectUnavailable(
      sendMessage(carol, conversationId, { body: "after", clientMessageId: `after-${suffix}` }),
    );
  });

  it("returns a stable inbox fingerprint that changes on new mail", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    await ensureActive(bob, conversationId);
    await sendMessage(alice, conversationId, { body: `sync one ${suffix}`, clientMessageId: `sync-1-${suffix}` });

    const first = await getInboxSync(bob);
    expect(first?.chats.map((row) => row.id)).toContain(conversationId);
    expect(first?.version).toMatch(/^[a-f0-9]{24}$/);
    expect(await getInboxSync(bob, first!.version)).toBeNull();

    await sendMessage(alice, conversationId, { body: `sync two ${suffix}`, clientMessageId: `sync-2-${suffix}` });
    const second = await getInboxSync(bob, first!.version);
    expect(second?.version).not.toBe(first!.version);
    expect(second?.chats.find((row) => row.id === conversationId)?.unread).toBeGreaterThan(
      first!.chats.find((row) => row.id === conversationId)!.unread,
    );

    const recipients = await pointerRecipients(alice, conversationId);
    expect(recipients.recipientIds).toContain(users.get("bob")!);
    expect(recipients.recipientIds).not.toContain(users.get("alice")!);
    expect(recipients.seq).toBeGreaterThan(0);
  });

  it("queues a message report, shows only its context, and removes on decision", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    await ensureActive(bob, conversationId);
    const marker = `reported message ${suffix}`;
    const message = await sendMessage(bob, conversationId, {
      body: marker,
      clientMessageId: `reported-${suffix}`,
    });
    const report = await reportMessages(alice, conversationId, [message.id], "SPAM", "unsolicited");
    const moderator = {
      id: alice.userId,
      universityId,
      roles: [{ role: "MODERATOR", universityId }],
    } as unknown as SessionUser;

    await expect(
      listMessageReports({ ...moderator, roles: [] } as unknown as SessionUser),
    ).rejects.toThrow(/moderation/i);

    const queue = await listMessageReports(moderator);
    expect(queue.map((row) => row.id)).toContain(report.id);
    const detail = await getMessageReportDetail(moderator, report.id);
    expect(detail?.messages.find((row) => row.id === message.id)?.reported).toBe(true);
    expect(detail?.messages.length).toBeLessThanOrEqual(21);

    await moderateMessageReport(moderator, { reportId: report.id, decision: "REMOVE", reason: "Repeated unsolicited message" });
    const page = await getConversationMessages(bob, conversationId);
    expect(page.messages.find((row) => row.id === message.id)?.body).toBe("Message deleted");
    expect(await getMessageReportDetail(moderator, report.id)).toMatchObject({ status: "RESOLVED" });
  });

  it("erases authored messages when the account is deleted", async () => {
    const alice = viewers.get("alice")!;
    const db = tenantDb(universityId);
    const row = await db.user.create({
      data: {
        universityId,
        email: `msg-delete-${suffix}@a-${suffix}.edu.ng`,
        username: `msgdelete${suffix}`.slice(0, 30),
        fullName: "Msg delete",
        passwordHash: "not-a-real-hash",
        emailVerified: true,
        status: "VERIFIED",
        consentPolicyVersion: "2026-01-01",
        consentAcceptedAt: new Date(),
        departmentNodeId: departmentId,
        level: 300,
        onboardingCompletedAt: new Date(),
        verifiedAt: new Date(),
      },
      select: { id: true, username: true },
    });
    const leaver = await makeViewer(row.id, row.username, universityId);
    const { conversationId } = await startDirectConversation(leaver, alice.username);
    await ensureActive(alice, conversationId);
    const marker = `delete me ${suffix}`;
    const message = await sendMessage(leaver, conversationId, { body: marker, clientMessageId: `delete-${suffix}` });

    await requestAccountDeletion(row.id, universityId);

    const page = await getConversationMessages(alice, conversationId);
    const tombstone = page.messages.find((item) => item.id === message.id);
    expect(tombstone?.body).toBe("Message deleted");
    expect(JSON.stringify(page)).not.toContain(marker);
  });

  it("keeps every new table inside the tenant client", async () => {
    const alice = viewers.get("alice")!;
    const bob = viewers.get("bob")!;
    const { conversationId } = await startDirectConversation(alice, bob.username);
    const other = tenantDb(otherUniversityId);
    expect(await other.conversation.findFirst({ where: { id: conversationId } })).toBeNull();
    expect(await other.conversationMember.findMany({ where: { conversationId } })).toHaveLength(0);
    expect(await other.message.findMany({ where: { conversationId } })).toHaveLength(0);
    expect(await other.messageReport.findMany({ where: { conversationId } })).toHaveLength(0);
  });
});
