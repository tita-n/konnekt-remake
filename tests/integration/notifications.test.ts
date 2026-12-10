import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import type { SocialViewer } from "@/lib/services/social";
import { setFollow } from "@/lib/services/follow";
import { sendMessage } from "@/lib/services/messaging";
import { enqueueNotification } from "@/lib/notifications/producers";
import { purgeNotificationData, runNotificationDispatcher } from "@/lib/notifications/dispatch";
import { getNotificationPreferences, saveNotificationPreferences } from "@/lib/notifications/preferences";
import { loadNotificationCenter, markNotificationsRead } from "@/lib/notifications/center";
import { toggleBlock } from "@/lib/services/moderation";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let otherUniversityId = "";
let collegeId = "";
let departmentId = "";
const ids = new Map<string, string>();
let viewer: SocialViewer;

async function makeUniversity(prefix: string): Promise<string> {
  const row = await platformDb.university.create({
    data: {
      name: `Notify ${prefix} ${suffix}`,
      shortName: `NT${prefix.toUpperCase()}`,
      slug: `notify-${prefix}-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`${prefix}-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  return row.id;
}

function viewerFor(userId: string, username: string, fullName: string): SocialViewer {
  return {
    userId,
    universityId,
    studentPath: buildStudentPath({
      universityId,
      college: { id: collegeId, name: "College of Computing" },
      faculty: null,
      department: { id: departmentId, name: "Software Engineering" },
      level: 300,
    }),
    departmentId,
    level: 300,
    username,
    fullName,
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

beforeAll(async () => {
  universityId = await makeUniversity("a");
  otherUniversityId = await makeUniversity("b");
  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: { universityId, type: "COLLEGE", name: "College of Computing", slug: `n-college-${suffix}`, levels: [100, 200, 300] },
    select: { id: true },
  });
  collegeId = college.id;
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `n-dept-${suffix}`,
      parentId: collegeId,
      path: `/college/n-dept-${suffix}`,
      levels: [100, 200, 300],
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
  for (const [key, name] of [
    ["actor", "Aisha Notify"],
    ["target", "Bola Notify"],
    ["third", "Chidi Notify"],
  ] as const) {
    const user = await db.user.create({
      data: {
        ...base,
        universityId,
        email: `notify-${key}-${suffix}@a-${suffix}.edu.ng`,
        username: `n${key}${suffix}`.slice(0, 30),
        fullName: name,
      },
      select: { id: true },
    });
    ids.set(key, user.id);
  }
  await platformDb.user.create({
    data: {
      ...base,
      universityId: otherUniversityId,
      email: `notify-other-${suffix}@b-${suffix}.edu.ng`,
      username: `nother${suffix}`.slice(0, 30),
      fullName: "Other Tenant",
    },
  });
  viewer = viewerFor(ids.get("actor")!, `nactor${suffix}`.slice(0, 30), "Aisha Notify");
});

beforeEach(async () => {
  __resetMemoryRateLimits();
  const db = tenantDb(universityId);
  await db.notification.deleteMany({});
  await db.notificationOutbox.deleteMany({});
  await db.notificationPreference.deleteMany({});
  await db.notificationCursor.deleteMany({});
});

afterAll(async () => {
  await platformDb.$disconnect();
});

async function drain(): Promise<void> {
  await runNotificationDispatcher(universityId, { limit: 100 });
}

describe("notification outbox and dispatcher", () => {
  it("delivers a follow notification to the target only", async () => {
    const db = tenantDb(universityId);
    await setFollow(viewer, { username: `ntarget${suffix}`.slice(0, 30), follow: true });
    expect(await db.notification.count({ where: { userId: ids.get("target")! } })).toBe(0);
    await drain();
    const rows = await db.notification.findMany({ where: { userId: ids.get("target")! } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe("FOLLOW");
    expect(rows[0]!.category).toBe("NEW_FOLLOWERS");
    expect(await db.notification.count({ where: { userId: viewer.userId } })).toBe(0);
    await db.follow.deleteMany({ where: { followerId: viewer.userId, followedId: ids.get("target")! } });
  });

  it("honours a switched-off category and never writes a row", async () => {
    const db = tenantDb(universityId);
    await saveNotificationPreferences(db, ids.get("target")!, universityId, { newFollowers: false });
    await setFollow(viewer, { username: `ntarget${suffix}`.slice(0, 30), follow: true });
    await drain();
    expect(await db.notification.count({ where: { userId: ids.get("target")!, kind: "FOLLOW" } })).toBe(0);
    await saveNotificationPreferences(db, ids.get("target")!, universityId, { newFollowers: true });
    await db.follow.deleteMany({ where: { followerId: viewer.userId, followedId: ids.get("target")! } });
  });

  it("refuses to notify somebody who blocked the actor before delivery", async () => {
    const db = tenantDb(universityId);
    await toggleBlock(viewerFor(ids.get("third")!, `nthird${suffix}`.slice(0, 30), "Chidi Notify"), `nactor${suffix}`.slice(0, 30));
    const post = await db.post.create({
      data: {
        universityId,
        authorId: ids.get("actor")!,
        body: "Blocked mention",
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
        audienceLevels: [],
      },
      select: { id: true },
    });
    await enqueueNotification(db, {
      universityId,
      kind: "MENTION",
      actorId: ids.get("actor")!,
      actorName: "Aisha Notify",
      dedupeKey: `block-test:${suffix}`,
      payload: {
        recipients: [ids.get("third")!],
        title: "mentioned you",
        targetType: "Post",
        targetId: post.id,
        postId: post.id,
      },
    });
    await drain();
    expect(await db.notification.count({ where: { userId: ids.get("third")! } })).toBe(0);
    await toggleBlock(viewerFor(ids.get("third")!, `nthird${suffix}`.slice(0, 30), "Chidi Notify"), `nactor${suffix}`.slice(0, 30));
  });

  it("caps mentions at ten recipients per post", async () => {
    const db = tenantDb(universityId);
    const post = await db.post.create({
      data: {
        universityId,
        authorId: ids.get("actor")!,
        body: "Mention burst",
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
        audienceLevels: [],
      },
      select: { id: true },
    });
    const recipients: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      const user = await db.user.create({
        data: {
          universityId,
          email: `mention-${index}-${suffix}@a-${suffix}.edu.ng`,
          username: `nmen${index}${suffix}`.slice(0, 30),
          fullName: `Mention ${index}`,
          passwordHash: "x",
          status: "VERIFIED",
          departmentNodeId: departmentId,
          level: 300,
          onboardingCompletedAt: new Date(),
        },
        select: { id: true },
      });
      recipients.push(user.id);
    }
    await enqueueNotification(db, {
      universityId,
      kind: "MENTION",
      actorId: ids.get("actor")!,
      dedupeKey: `mention-cap:${suffix}`,
      payload: { recipients, title: "mentioned you", targetType: "Post", targetId: post.id, postId: post.id },
    });
    await drain();
    expect(await db.notification.count({ where: { dedupeKey: { startsWith: `mention-cap:${suffix}` } } })).toBe(10);
  });

  it("is idempotent when two dispatcher runs race on the same outbox row", async () => {
    const db = tenantDb(universityId);
    const post = await db.post.create({
      data: {
        universityId,
        authorId: ids.get("actor")!,
        body: "Race",
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
        audienceLevels: [],
      },
      select: { id: true },
    });
    const row = await enqueueNotification(db, {
      universityId,
      kind: "MENTION",
      actorId: ids.get("actor")!,
      dedupeKey: `race:${suffix}`,
      payload: {
        recipients: [ids.get("third")!],
        title: "mentioned you",
        targetType: "Post",
        targetId: post.id,
        postId: post.id,
      },
    });
    await Promise.all([
      runNotificationDispatcher(universityId, { outboxIds: [row!.id] }),
      runNotificationDispatcher(universityId, { outboxIds: [row!.id] }),
      runNotificationDispatcher(universityId, { outboxIds: [row!.id] }),
    ]);
    expect(await db.notification.count({ where: { userId: ids.get("third")!, targetId: post.id } })).toBe(1);
    const outbox = await db.notificationOutbox.findUnique({ where: { id: row!.id } });
    expect(outbox?.status).toBe("DONE");
  });

  it("collapses several messages in one conversation into one unread row", async () => {
    const db = tenantDb(universityId);
    const conversation = await db.conversation.create({
      data: {
        universityId,
        type: "GROUP",
        name: "Notify group",
        createdById: ids.get("actor")!,
        lastSeq: 1,
        lastMessageAt: new Date(),
      },
      select: { id: true },
    });
    await db.conversationMember.createMany({
      data: [
        { universityId, conversationId: conversation.id, userId: ids.get("actor")!, role: "OWNER", state: "ACTIVE", lastReadSeq: 1 },
        { universityId, conversationId: conversation.id, userId: ids.get("target")!, role: "MEMBER", state: "ACTIVE" },
      ],
    });
    await db.message.create({
      data: {
        universityId,
        conversationId: conversation.id,
        seq: 1,
        senderId: ids.get("actor")!,
        kind: "SYSTEM",
        body: "created the group",
        clientMessageId: `system:${conversation.id}:1`,
      },
    });
    await sendMessage(viewer, conversation.id, { body: "First", clientMessageId: `m1-${suffix}` });
    await sendMessage(viewer, conversation.id, { body: "Second", clientMessageId: `m2-${suffix}` });
    await drain();
    const rows = await db.notification.findMany({
      where: { userId: ids.get("target")!, targetType: "Conversation", targetId: conversation.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.collapseKey).toBe(`conversation:${conversation.id}`);
    const page = await loadNotificationCenter(viewerFor(ids.get("target")!, `ntarget${suffix}`.slice(0, 30), "Bola Notify"));
    expect(page.items.some((item) => item.targetId === conversation.id)).toBe(true);
  });

  it("keeps rows inside their tenant and marks them read for the owner only", async () => {
    const db = tenantDb(otherUniversityId);
    expect(await db.notification.count()).toBe(0);
    const own = tenantDb(universityId);
    await enqueueNotification(own, {
      universityId,
      kind: "FOLLOW",
      category: "NEW_FOLLOWERS",
      actorId: ids.get("actor")!,
      dedupeKey: `tenant-own:${suffix}`,
      payload: { recipients: [ids.get("target")!], title: "started following you", targetType: "Profile", targetId: `ntarget${suffix}`.slice(0, 30) },
    });
    await drain();
    const row = await own.notification.findFirst({ where: { userId: ids.get("target")! } });
    expect(row).not.toBeNull();
    const targetViewer = viewerFor(ids.get("target")!, `ntarget${suffix}`.slice(0, 30), "Bola Notify");
    await markNotificationsRead(own, targetViewer, { all: true });
    expect(await own.notification.count({ where: { userId: ids.get("target")!, readAt: null } })).toBe(0);
    const prefs = await getNotificationPreferences(own, ids.get("target")!);
    expect(prefs.newFollowers).toBe(true);
  });
  it("hides an existing row at open time once the actor is blocked", async () => {
    const db = tenantDb(universityId);
    const target = viewerFor(ids.get("target")!, `ntarget${suffix}`.slice(0, 30), "Bola Notify");
    await enqueueNotification(db, {
      universityId,
      kind: "FOLLOW",
      category: "NEW_FOLLOWERS",
      actorId: ids.get("actor")!,
      dedupeKey: `open-block:${suffix}`,
      payload: { recipients: [ids.get("target")!], title: "started following you", targetType: "Profile", targetId: `nactor${suffix}`.slice(0, 30) },
    });
    await drain();
    expect((await loadNotificationCenter(target)).items.some((item) => item.kind === "FOLLOW")).toBe(true);
    await toggleBlock(target, `nactor${suffix}`.slice(0, 30));
    expect((await loadNotificationCenter(target)).items.some((item) => item.kind === "FOLLOW")).toBe(false);
    await toggleBlock(target, `nactor${suffix}`.slice(0, 30));
  });

  it("delivers verification and suspension notices to inactive accounts", async () => {
    const db = tenantDb(universityId);
    const pending = await db.user.create({
      data: {
        universityId,
        email: `pending-${suffix}@a-${suffix}.edu.ng`,
        username: `npending${suffix}`.slice(0, 30),
        fullName: "Pending Notify",
        passwordHash: "x",
        status: "PENDING",
        departmentNodeId: departmentId,
        level: 300,
        onboardingCompletedAt: new Date(),
      },
      select: { id: true },
    });
    await enqueueNotification(db, {
      universityId,
      kind: "VERIFICATION_DECISION",
      category: "MODERATION_ACCOUNT",
      dedupeKey: `pending-verify:${suffix}`,
      payload: {
        recipients: [pending.id],
        completeTitle: true,
        title: "Your verification was approved",
        targetType: "Status",
        targetId: pending.id,
      },
    });
    await drain();
    expect(await db.notification.count({ where: { userId: pending.id, kind: "VERIFICATION_DECISION" } })).toBe(1);
  });

  it("purges personal rows after their 30-day retention", async () => {
    const db = tenantDb(universityId);
    await db.notification.create({
      data: {
        universityId,
        userId: ids.get("target")!,
        kind: "FOLLOW",
        category: "NEW_FOLLOWERS",
        title: "started following you",
        targetType: "Profile",
        targetId: `nactor${suffix}`.slice(0, 30),
        dedupeKey: `expired:${suffix}`,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const result = await purgeNotificationData(db);
    expect(result.notifications).toBeGreaterThanOrEqual(1);
    expect(await db.notification.count({ where: { dedupeKey: `expired:${suffix}` } })).toBe(0);
  });
});
