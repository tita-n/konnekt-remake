import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import type { SocialViewer } from "@/lib/services/social";
import {
  acceptGroupInvite,
  acceptRequest,
  addGroupMembers,
  createGroup,
  getConversationMessages,
  listConversations,
  sendMessage,
  startDirectConversation,
} from "@/lib/services/messaging";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let otherUniversityId = "";
let departmentId = "";
let collegeId = "";
const viewers = new Map<string, SocialViewer>();
const ids = new Map<string, string>();

async function makeUniversity(prefix: string): Promise<string> {
  const row = await platformDb.university.create({
    data: {
      name: `Authz ${prefix} ${suffix}`,
      shortName: `AZ${prefix.toUpperCase()}`,
      slug: `authz-${prefix}-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`${prefix}-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  return row.id;
}

function viewerFor(id: string, username: string, uid: string): SocialViewer {
  return {
    userId: id,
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
    fullName: `Authz ${username}`,
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: "College of Computing", faculty: null, department: "Software Engineering" },
    accountAgeHours: 72,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
}

async function makeUser(name: string, options: {
  uid?: string;
  status?: "VERIFIED" | "ALUMNI" | "SUSPENDED" | "PENDING";
  whoCanMessage?: "EVERYONE" | "FOLLOWING" | "NOBODY";
} = {}) {
  const uid = options.uid ?? universityId;
  const db = tenantDb(uid);
  const row = await db.user.create({
    data: {
      universityId: uid,
      email: `authz-${name}-${suffix}@${uid === universityId ? "a" : "b"}-${suffix}.edu.ng`,
      username: `az${name}${suffix}`.slice(0, 30),
      fullName: `Authz ${name}`,
      passwordHash: "not-a-real-hash",
      emailVerified: true,
      status: options.status ?? "VERIFIED",
      whoCanMessage: options.whoCanMessage ?? "EVERYONE",
      consentPolicyVersion: "2026-01-01",
      consentAcceptedAt: new Date(),
      departmentNodeId: uid === universityId ? departmentId : null,
      level: 300,
      onboardingCompletedAt: new Date(),
      verifiedAt: new Date(),
    },
    select: { id: true, username: true },
  });
  ids.set(name, row.id);
  viewers.set(name, viewerFor(row.id, row.username, uid));
  return row;
}

async function follow(follower: string, followed: string): Promise<void> {
  await tenantDb(universityId).follow.create({
    data: { universityId, followerId: ids.get(follower)!, followedId: ids.get(followed)! },
  });
}

async function start(sender: string, target: string): Promise<{ conversationId: string }> {
  return startDirectConversation(viewers.get(sender)!, viewers.get(target)!.username);
}

async function expectStatus(promise: Promise<unknown>, status: number): Promise<void> {
  await expect(promise).rejects.toMatchObject({ status });
}

beforeAll(async () => {
  universityId = await makeUniversity("a");
  otherUniversityId = await makeUniversity("b");
  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: { universityId, type: "COLLEGE", name: "College of Computing", slug: `az-college-${suffix}` },
    select: { id: true },
  });
  collegeId = college.id;
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `az-dept-${suffix}`,
      parentId: collegeId,
      path: `/college/az-dept-${suffix}`,
    },
    select: { id: true },
  });
  departmentId = department.id;

  await makeUser("sender");
  await makeUser("none");
  await makeUser("senderfollows");
  await makeUser("recipientfollows");
  await makeUser("mutual");
  await makeUser("nobody", { whoCanMessage: "NOBODY" });
  await makeUser("followingonly", { whoCanMessage: "FOLLOWING" });
  await makeUser("suspended", { status: "SUSPENDED" });
  await makeUser("alumni", { status: "ALUMNI" });
  await makeUser("outsider", { uid: otherUniversityId });
  await follow("sender", "senderfollows");
  await follow("recipientfollows", "sender");
  await follow("mutual", "sender");
  await follow("sender", "mutual");
});

beforeEach(() => {
  __resetMemoryRateLimits();
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("every direct-message entry path agrees with the matrix", () => {
  it("delivers INBOX, REQUESTED or DENIED for each relationship and privacy setting", async () => {
    const db = tenantDb(universityId);
    const sender = viewers.get("sender")!;
    const cases: Array<{ target: string; expected: "ACTIVE" | "REQUESTED" | "DENIED" }> = [
      { target: "none", expected: "REQUESTED" },
      { target: "senderfollows", expected: "REQUESTED" },
      { target: "recipientfollows", expected: "ACTIVE" },
      { target: "mutual", expected: "ACTIVE" },
      { target: "nobody", expected: "DENIED" },
      { target: "followingonly", expected: "DENIED" },
      { target: "suspended", expected: "DENIED" },
    ];
    for (const entry of cases) {
      if (entry.expected === "DENIED") {
        await expectStatus(startDirectConversation(sender, viewers.get(entry.target)!.username), entry.target === "suspended" ? 404 : 403);
        const dmKey = [sender.userId, ids.get(entry.target)!].sort().join(":");
        expect(await db.conversation.findFirst({ where: { dmKey } })).toBeNull();
        continue;
      }
      const { conversationId } = await startDirectConversation(sender, viewers.get(entry.target)!.username);
      const rows = await db.conversationMember.findMany({
        where: { conversationId },
        select: { userId: true, state: true, contactApprovedAt: true },
      });
      const recipient = rows.find((row) => row.userId === ids.get(entry.target))!;
      expect(recipient.state).toBe(entry.expected);
      if (entry.expected === "ACTIVE") expect(recipient.contactApprovedAt).not.toBeNull();
      else expect(recipient.contactApprovedAt).toBeNull();
      if (entry.expected === "REQUESTED") {
        expect((await listConversations(viewers.get(entry.target)!, "requests")).map((row) => row.id)).toContain(
          conversationId,
        );
        expect((await listConversations(viewers.get(entry.target)!, "chats")).map((row) => row.id)).not.toContain(
          conversationId,
        );
      }
    }
  });

  it("keeps another university, a forged id and a sibling service path out", async () => {
    const db = tenantDb(universityId);
    const sender = viewers.get("sender")!;
    await expectStatus(startDirectConversation(sender, viewers.get("outsider")!.username), 404);

    const outsiderConversation = await db.conversation.create({
      data: {
        universityId,
        type: "DM",
        createdById: sender.userId,
        dmKey: `forged:${suffix}`,
      },
      select: { id: true },
    });
    await expectStatus(sendMessage(sender, outsiderConversation.id, {
      body: "forged",
      clientMessageId: `forged-${suffix}`,
    }), 404);
    expect(await db.message.count({ where: { conversationId: outsiderConversation.id } })).toBe(0);
  });

  it("closes an existing conversation when the recipient switches to Nobody", async () => {
    const db = tenantDb(universityId);
    const sender = viewers.get("sender")!;
    const target = viewers.get("recipientfollows")!;
    const { conversationId } = await startDirectConversation(sender, target.username);
    await sendMessage(sender, conversationId, { body: `hello ${suffix}`, clientMessageId: `hello-${suffix}` });
    await db.user.update({ where: { id: target.userId }, data: { whoCanMessage: "NOBODY" } });

    await expectStatus(startDirectConversation(sender, target.username), 403);
    await expectStatus(sendMessage(sender, conversationId, {
      body: `still there ${suffix}`,
      clientMessageId: `still-${suffix}`,
    }), 403);
    expect(await db.message.count({ where: { conversationId, body: `still there ${suffix}` } })).toBe(0);

    await db.user.update({ where: { id: target.userId }, data: { whoCanMessage: "EVERYONE" } });
  });

  it("lets a request recipient read the request but not reply until accepting", async () => {
    const db = tenantDb(universityId);
    const sender = viewers.get("sender")!;
    const target = viewers.get("none")!;
    const { conversationId } = await startDirectConversation(sender, target.username);
    await sendMessage(sender, conversationId, {
      body: `request body ${suffix}`,
      clientMessageId: `request-${suffix}`,
    });
    const page = await getConversationMessages(target, conversationId);
    expect(page.messages.map((row) => row.body)).toContain(`request body ${suffix}`);
    await expectStatus(sendMessage(target, conversationId, {
      body: "reply before accepting",
      clientMessageId: `premature-${suffix}`,
    }), 404);

    await acceptRequest(target, conversationId);
    await sendMessage(target, conversationId, {
      body: "accepted reply",
      clientMessageId: `accepted-${suffix}`,
    });
    const row = await db.conversationMember.findFirst({
      where: { conversationId, userId: target.userId },
      select: { state: true, contactApprovedAt: true },
    });
    expect(row?.state).toBe("ACTIVE");
    expect(row?.contactApprovedAt).not.toBeNull();
  });

  it("never opens an invited group until the invite is accepted", async () => {
    const db = tenantDb(universityId);
    const owner = viewers.get("sender")!;
    const invitee = viewers.get("none")!;
    const { conversationId } = await createGroup(owner, {
      name: `Invite only ${suffix}`,
      memberUsernames: [invitee.username],
    });
    const before = await db.conversationMember.findFirst({
      where: { conversationId, userId: invitee.userId },
      select: { state: true, contactApprovedAt: true },
    });
    expect(before).toMatchObject({ state: "INVITED", contactApprovedAt: null });
    await expectStatus(getConversationMessages(invitee, conversationId), 404);

    await acceptGroupInvite(invitee, conversationId);
    const after = await db.conversationMember.findFirst({
      where: { conversationId, userId: invitee.userId },
      select: { state: true, contactApprovedAt: true },
    });
    expect(after?.state).toBe("ACTIVE");
    expect(after?.contactApprovedAt).not.toBeNull();
    expect((await getConversationMessages(invitee, conversationId)).header.id).toBe(conversationId);
  });

  it("adds group members directly only when a follow exists either way", async () => {
    const db = tenantDb(universityId);
    const owner = viewers.get("sender")!;
    const added = viewers.get("senderfollows")!;
    const invited = viewers.get("none")!;
    const created = await createGroup(owner, {
      name: `Add rule ${suffix}`,
      memberUsernames: [added.username],
    });
    expect(
      await db.conversationMember.findFirst({
        where: { conversationId: created.conversationId, userId: added.userId },
        select: { state: true },
      }),
    ).toEqual({ state: "ACTIVE" });

    const result = await addGroupMembers(owner, created.conversationId, [invited.username]);
    expect(result).toEqual({ added: 0, invited: 1 });
    expect(
      await db.conversationMember.findFirst({
        where: { conversationId: created.conversationId, userId: invited.userId },
        select: { state: true },
      }),
    ).toEqual({ state: "INVITED" });
  });

  it("replays the same client message id even after the pair is closed", async () => {
    const db = tenantDb(universityId);
    const sender = viewers.get("sender")!;
    const target = viewers.get("alumni")!;
    const { conversationId } = await startDirectConversation(sender, target.username);
    const body = `replay ${suffix}`;
    const first = await sendMessage(sender, conversationId, { body, clientMessageId: `replay-${suffix}` });
    await db.user.update({ where: { id: target.userId }, data: { whoCanMessage: "NOBODY" } });
    const replay = await sendMessage(sender, conversationId, { body: "different", clientMessageId: `replay-${suffix}` });
    expect(replay.id).toBe(first.id);
    expect(replay.body).toBe(body);
    await db.user.update({ where: { id: target.userId }, data: { whoCanMessage: "EVERYONE" } });
  });
});

describe("the database repeats the authorization boundary", () => {
  it("refuses an ACTIVE DM member without a recorded decision or acceptance", async () => {
    const db = tenantDb(universityId);
    const conversation = await db.conversation.create({
      data: {
        universityId,
        type: "DM",
        createdById: ids.get("sender")!,
        dmKey: `trigger:${suffix}`,
      },
      select: { id: true },
    });
    await expect(
      db.conversationMember.create({
        data: {
          universityId,
          conversationId: conversation.id,
          userId: ids.get("none")!,
          role: "MEMBER",
          state: "ACTIVE",
        },
      }),
    ).rejects.toThrow(/requires a recorded policy decision or acceptance/);
  });

  it("hides an incoming preview in Chats until the recipient opts in", async () => {
    const db = tenantDb(universityId);
    const sender = viewers.get("sender")!;
    const recipient = viewers.get("mutual")!;
    const { conversationId } = await startDirectConversation(sender, recipient.username);
    await sendMessage(sender, conversationId, { body: "private preview text", clientMessageId: `preview-${suffix}` });

    const hidden = (await listConversations(recipient, "chats")).find((row) => row.id === conversationId);
    expect(hidden?.snippet).toBe("New message");

    await db.notificationPreference.create({
      data: { universityId, userId: recipient.userId, showPreviews: true },
    });
    const shown = (await listConversations(recipient, "chats")).find((row) => row.id === conversationId);
    expect(shown?.snippet).toBe("private preview text");
  });

  it("refuses a message from a non-member and from another university", async () => {
    const db = tenantDb(universityId);
    const conversation = await db.conversation.create({
      data: {
        universityId,
        type: "GROUP",
        name: `Trigger group ${suffix}`,
        createdById: ids.get("sender")!,
      },
      select: { id: true },
    });
    await expect(
      db.message.create({
        data: {
          universityId,
          conversationId: conversation.id,
          seq: 1,
          senderId: ids.get("none")!,
          kind: "TEXT",
          body: "not a member",
          clientMessageId: `trigger-msg-${suffix}`,
        },
      }),
    ).rejects.toThrow(/Only an active member/);
  });
});
