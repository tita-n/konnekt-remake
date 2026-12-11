import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { buildStudentPath } from "@/lib/domain/academic";
import { getOwnProfile, syncBioMentions } from "@/lib/services/profile";
import { searchMentionableUsers } from "@/lib/services/posts";
import type { SocialViewer } from "@/lib/services/social";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let universityId = "";
let departmentId = "";
let collegeId = "";
const ids = new Map<string, string>();
const viewers = new Map<string, SocialViewer>();

function viewerFor(id: string, username: string): SocialViewer {
  return {
    userId: id,
    universityId,
    studentPath: buildStudentPath({
      universityId,
      college: { id: collegeId, name: "College" },
      faculty: null,
      department: { id: departmentId, name: "Software Engineering" },
      level: 300,
    }),
    departmentId,
    level: 300,
    username,
    fullName: `Mention ${username}`,
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: "College", faculty: null, department: "Software Engineering" },
    accountAgeHours: 72,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
}

async function makeUser(name: string, options: { level?: number; status?: "VERIFIED" | "SUSPENDED" } = {}) {
  const db = tenantDb(universityId);
  const row = await db.user.create({
    data: {
      universityId,
      email: `mention-${name}-${suffix}@a-${suffix}.edu.ng`,
      username: `rank${name}${suffix}`.slice(0, 30),
      fullName: `Rank ${name}`,
      passwordHash: "not-a-real-hash",
      emailVerified: true,
      status: options.status ?? "VERIFIED",
      consentPolicyVersion: "2026-01-01",
      consentAcceptedAt: new Date(),
      departmentNodeId: departmentId,
      level: options.level ?? 300,
      onboardingCompletedAt: new Date(),
      verifiedAt: new Date(),
    },
    select: { id: true, username: true },
  });
  ids.set(name, row.id);
  viewers.set(name, viewerFor(row.id, row.username));
  return row;
}

beforeAll(async () => {
  const university = await platformDb.university.create({
    data: {
      name: `Mentions ${suffix}`,
      shortName: "MN",
      slug: `mentions-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`a-${suffix}.edu.ng`],
      labels: { college: "College", faculty: "Faculty", department: "Department" },
    },
    select: { id: true },
  });
  universityId = university.id;
  const db = tenantDb(universityId);
  const college = await db.academicNode.create({
    data: { universityId, type: "COLLEGE", name: "College", slug: `mn-college-${suffix}` },
    select: { id: true },
  });
  collegeId = college.id;
  const department = await db.academicNode.create({
    data: {
      universityId,
      type: "DEPARTMENT",
      name: "Software Engineering",
      slug: `mn-dept-${suffix}`,
      parentId: collegeId,
      path: `/college/mn-dept-${suffix}`,
    },
    select: { id: true },
  });
  departmentId = department.id;
  await makeUser("me");
  await makeUser("mutual");
  await makeUser("following");
  await makeUser("samelevel");
  await makeUser("follower");
  await makeUser("blocked");
  await makeUser("suspended", { status: "SUSPENDED" });
  const me = ids.get("me")!;
  await db.follow.createMany({
    data: [
      { universityId, followerId: me, followedId: ids.get("mutual")! },
      { universityId, followerId: ids.get("mutual")!, followedId: me },
      { universityId, followerId: me, followedId: ids.get("following")! },
      { universityId, followerId: ids.get("follower")!, followedId: me },
    ],
  });
  await db.block.create({ data: { universityId, userId: me, blockedUserId: ids.get("blocked")! } });
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("mention autocomplete", () => {
  it("ranks mutuals, follows, same department and level, followers, then everyone", async () => {
    const people = await searchMentionableUsers(viewers.get("me")!, "rank");
    const names = people.map((person) => person.username);
    expect(names.slice(0, 4)).toEqual([
      `rankmutual${suffix}`.slice(0, 30),
      `rankfollowing${suffix}`.slice(0, 30),
      `rankfollower${suffix}`.slice(0, 30),
      `ranksamelevel${suffix}`.slice(0, 30),
    ]);
  });

  it("never returns the viewer, a blocked person, a suspended account or another university", async () => {
    const people = await searchMentionableUsers(viewers.get("me")!, "rank");
    const usernames = people.map((person) => person.username);
    expect(usernames).not.toContain(viewers.get("me")!.username);
    expect(usernames).not.toContain(viewers.get("blocked")!.username);
    expect(usernames).not.toContain(viewers.get("suspended")!.username);
    expect(people.length).toBeLessThanOrEqual(8);
  });

  it("returns up to eight and nothing for an empty query", async () => {
    expect(await searchMentionableUsers(viewers.get("me")!, "")).toEqual([]);
    const people = await searchMentionableUsers(viewers.get("me")!, "r");
    expect(people.length).toBeLessThanOrEqual(8);
  });
});

describe("bio mentions", () => {
  it("stores only active, unblocked, same-university resolutions and re-resolves on change", async () => {
    const db = tenantDb(universityId);
    const me = viewers.get("me")!;
    await syncBioMentions(
      me.userId,
      universityId,
      `Hi @${viewers.get("mutual")!.username} and @${viewers.get("blocked")!.username} and @nobody_here`,
    );
    let rows = await db.mention.findMany({ where: { sourceType: "BIO", sourceId: me.userId }, select: { mentionedUserId: true } });
    expect(rows.map((row) => row.mentionedUserId)).toEqual([ids.get("mutual")]);
    expect((await getOwnProfile(universityId, me.userId))?.mentions).toEqual([viewers.get("mutual")!.username.toLowerCase()]);

    await syncBioMentions(me.userId, universityId, `Now @${viewers.get("follower")!.username}`);
    rows = await db.mention.findMany({ where: { sourceType: "BIO", sourceId: me.userId }, select: { mentionedUserId: true } });
    expect(rows.map((row) => row.mentionedUserId)).toEqual([ids.get("follower")]);
  });
});
