import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import type { SocialViewer } from "@/lib/services/social";
import {
  createEvent,
  getHappeningNow,
  getMyEvents,
  getUpcomingEvent,
  listEvents,
  rsvpEvent,
} from "@/lib/services/events";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let university: { id: string };
let otherUniversity: { id: string };
let college: { id: string };
let otherCollege: { id: string };
let faculty: { id: string };
let otherFaculty: { id: string };
let department: { id: string };
let siblingDepartment: { id: string };
let otherDepartment: { id: string };

let student: { id: string };
let peer: { id: string };
let otherLevel: { id: string };
let sibling: { id: string };
let otherCollegeStudent: { id: string };
let adminStudent: { id: string };
let communityStaff: { id: string };
let officialStaff: { id: string };

let publicCommunity: { id: string };
let requestCommunity: { id: string };
let inviteCommunity: { id: string };
let officialAccount: { id: string };

const ids = {
  public: `m-public-${suffix}`,
  college: `m-college-${suffix}`,
  faculty: `m-faculty-${suffix}`,
  department: `m-department-${suffix}`,
  level: `m-level-${suffix}`,
  customDepartment: `m-custom-${suffix}`,
  publicLevel: `m-public-level-${suffix}`,
  communityPublic: `m-community-public-${suffix}`,
  communityRequestMember: `m-community-request-member-${suffix}`,
  communityRequestOutsider: `m-community-request-outsider-${suffix}`,
  communityInvite: `m-community-invite-${suffix}`,
  official: `m-official-${suffix}`,
  today: `m-today-${suffix}`,
  nextWeek: `m-nextweek-${suffix}`,
  past: `m-past-${suffix}`,
  live: `m-live-${suffix}`,
};

function viewer(
  user: { id: string },
  path: Array<string | number>,
  overrides: Partial<SocialViewer> = {},
): SocialViewer {
  return {
    userId: user.id,
    universityId: university.id,
    studentPath: path,
    departmentId: String(path[path.length - 2]),
    level: Number(path[path.length - 1]),
    username: `u${user.id.slice(-6)}`,
    fullName: `Student ${user.id.slice(-4)}`,
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
    lineage: { college: null, faculty: null, department: "Department" },
    accountAgeHours: 1000,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
    ...overrides,
  };
}

const insideViewer = () => viewer(student, [university.id, college.id, faculty.id, department.id, 300]);
const peerViewer = () => viewer(peer, [university.id, college.id, faculty.id, department.id, 300]);
const otherLevelViewer = () =>
  viewer(otherLevel, [university.id, college.id, faculty.id, department.id, 200]);
const siblingViewer = () =>
  viewer(sibling, [university.id, college.id, faculty.id, siblingDepartment.id, 300]);
const otherCollegeViewer = () =>
  viewer(otherCollegeStudent, [university.id, otherCollege.id, otherFaculty.id, otherDepartment.id, 300]);
// Same academic-node shape, different tenant: the hub must be empty here even
// for an event a student marked PUBLIC inside the first university.
const outsideUniversityViewer = (): SocialViewer => ({
  ...viewer(sibling, [otherUniversity.id, college.id, faculty.id, department.id, 300]),
  universityId: otherUniversity.id,
  studentPath: [otherUniversity.id, college.id, faculty.id, department.id, 300],
});

async function makeEvent(data: {
  id: string;
  title: string;
  creatorId: string;
  organiserKind?: "USER" | "COMMUNITY" | "OFFICIAL";
  communityId?: string | null;
  officialAccountId?: string | null;
  audienceKind: "PUBLIC" | "COLLEGE" | "FACULTY" | "DEPARTMENT" | "LEVEL" | "CUSTOM" | "COMMUNITY";
  audiencePath: string[];
  audienceLevels?: number[];
  startsAt: Date;
  endsAt: Date;
  category?: "TECH" | "ACADEMIC" | "MEETUP";
  status?: "SCHEDULED" | "CANCELLED" | "REMOVED";
}) {
  return tenantDb(university.id).event.create({
    data: {
      id: data.id,
      universityId: university.id,
      createdById: data.creatorId,
      organiserKind: data.organiserKind ?? "USER",
      communityId: data.communityId ?? null,
      officialAccountId: data.officialAccountId ?? null,
      audienceKind: data.audienceKind,
      audiencePath: data.audiencePath,
      audienceLevels: data.audienceLevels ?? [],
      title: data.title,
      description: "Events hub matrix event.",
      category: data.category ?? "MEETUP",
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      timezone: "Africa/Lagos",
      venueName: "Test Hall",
      waitlistEnabled: true,
      checkInEnabled: true,
      allowOutsideSharing: false,
      ...(data.status ? { status: data.status } : {}),
    },
  });
}

beforeAll(async () => {
  university = await platformDb.university.create({
    data: {
      name: `Matrix ${suffix}`,
      shortName: "MAT",
      slug: `matrix-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`matrix-${suffix}.edu.ng`],
      labels: {},
      timezone: "Africa/Lagos",
    },
    select: { id: true },
  });
  otherUniversity = await platformDb.university.create({
    data: {
      name: `Matrix Outside ${suffix}`,
      shortName: "MOUT",
      slug: `matrix-outside-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`matrix-outside-${suffix}.edu.ng`],
      labels: {},
      timezone: "Africa/Lagos",
    },
    select: { id: true },
  });

  college = await platformDb.academicNode.create({
    data: { universityId: university.id, type: "COLLEGE", name: "College A", slug: `col-a-${suffix}`, path: "" },
    select: { id: true },
  });
  otherCollege = await platformDb.academicNode.create({
    data: { universityId: university.id, type: "COLLEGE", name: "College B", slug: `col-b-${suffix}`, path: "" },
    select: { id: true },
  });
  faculty = await platformDb.academicNode.create({
    data: {
      universityId: university.id,
      parentId: college.id,
      type: "FACULTY",
      name: "Faculty A",
      slug: `fac-a-${suffix}`,
      path: college.id,
    },
    select: { id: true },
  });
  otherFaculty = await platformDb.academicNode.create({
    data: {
      universityId: university.id,
      parentId: otherCollege.id,
      type: "FACULTY",
      name: "Faculty B",
      slug: `fac-b-${suffix}`,
      path: otherCollege.id,
    },
    select: { id: true },
  });
  department = await platformDb.academicNode.create({
    data: {
      universityId: university.id,
      parentId: faculty.id,
      type: "DEPARTMENT",
      name: "Department A",
      slug: `dep-a-${suffix}`,
      path: `${college.id}/${faculty.id}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  siblingDepartment = await platformDb.academicNode.create({
    data: {
      universityId: university.id,
      parentId: faculty.id,
      type: "DEPARTMENT",
      name: "Department B",
      slug: `dep-b-${suffix}`,
      path: `${college.id}/${faculty.id}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });
  otherDepartment = await platformDb.academicNode.create({
    data: {
      universityId: university.id,
      parentId: otherFaculty.id,
      type: "DEPARTMENT",
      name: "Department C",
      slug: `dep-c-${suffix}`,
      path: `${otherCollege.id}/${otherFaculty.id}`,
      levels: [100, 200, 300, 400],
    },
    select: { id: true },
  });

  const base = {
    passwordHash: "not-a-real-hash",
    emailVerified: true,
    status: "VERIFIED" as const,
    consentPolicyVersion: "2026-01-01",
    consentAcceptedAt: new Date(),
    verifiedAt: new Date(),
  };
  const user = (name: string, level: number, departmentId: string) =>
    platformDb.user.create({
      data: {
        ...base,
        universityId: university.id,
        email: `${name}-${suffix}@matrix-${suffix}.edu.ng`,
        username: `${name}${suffix}`.slice(0, 20),
        fullName: `${name} Student`,
        matricNumber: `MAT/2024/${name.slice(0, 3).toUpperCase()}${level}`,
        matricNormalized: `MAT/2024/${name.slice(0, 3).toUpperCase()}${level}`,
        level,
        departmentNodeId: departmentId,
      },
      select: { id: true },
    });

  student = await user("student", 300, department.id);
  peer = await user("peer", 300, department.id);
  otherLevel = await user("otherlevel", 200, department.id);
  sibling = await user("sibling", 300, siblingDepartment.id);
  otherCollegeStudent = await user("othercollege", 300, otherDepartment.id);
  adminStudent = await user("adminuser", 400, department.id);
  communityStaff = await user("commstaff", 400, department.id);
  officialStaff = await user("offstaff", 400, department.id);

  publicCommunity = await platformDb.community.create({
    data: {
      universityId: university.id,
      name: `Public Community ${suffix}`,
      nameNormalized: `publiccommunity${suffix}`,
      slug: `public-community-${suffix}`,
      description: "Public community",
      category: "ACADEMIC",
      privacy: "PUBLIC",
      createdById: communityStaff.id,
    },
    select: { id: true },
  });
  requestCommunity = await platformDb.community.create({
    data: {
      universityId: university.id,
      name: `Request Community ${suffix}`,
      nameNormalized: `requestcommunity${suffix}`,
      slug: `request-community-${suffix}`,
      description: "Request community",
      category: "ACADEMIC",
      privacy: "REQUEST",
      createdById: communityStaff.id,
    },
    select: { id: true },
  });
  inviteCommunity = await platformDb.community.create({
    data: {
      universityId: university.id,
      name: `Invite Community ${suffix}`,
      nameNormalized: `invitecommunity${suffix}`,
      slug: `invite-community-${suffix}`,
      description: "Invite community",
      category: "ACADEMIC",
      privacy: "INVITE_ONLY",
      createdById: communityStaff.id,
    },
    select: { id: true },
  });
  await platformDb.communityMember.createMany({
    data: [
      { universityId: university.id, communityId: publicCommunity.id, userId: communityStaff.id, role: "OWNER" },
      { universityId: university.id, communityId: requestCommunity.id, userId: communityStaff.id, role: "OWNER" },
      { universityId: university.id, communityId: requestCommunity.id, userId: student.id, role: "MEMBER" },
      { universityId: university.id, communityId: requestCommunity.id, userId: peer.id, role: "MEMBER" },
    ],
  });

  officialAccount = await platformDb.officialAccount.create({
    data: {
      universityId: university.id,
      name: `Official ${suffix}`,
      nameNormalized: `official${suffix}`,
      slug: `official-${suffix}`,
      category: "ICT",
      description: "Official account",
    },
    select: { id: true },
  });
  await platformDb.officialAccountStaff.create({
    data: {
      universityId: university.id,
      officialAccountId: officialAccount.id,
      userId: officialStaff.id,
    },
  });

  const now = Date.now();
  const tomorrow = new Date(now + DAY);
  const tomorrowEnd = new Date(now + DAY + 2 * HOUR);
  const todayStart = new Date(now + 5 * 60 * 1000);
  const todayEnd = new Date(now + 2 * HOUR);
  const nextWeekStart = new Date(now + 9 * DAY);
  const nextWeekEnd = new Date(now + 9 * DAY + 2 * HOUR);
  const pastStart = new Date(now - 2 * DAY);
  const pastEnd = new Date(now - 2 * DAY + 2 * HOUR);
  const liveStart = new Date(now - 10 * 60 * 1000);
  const liveEnd = new Date(now + HOUR);

  await makeEvent({
    id: ids.public,
    title: "Public campus event",
    creatorId: student.id,
    audienceKind: "PUBLIC",
    audiencePath: ["PUBLIC"],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.college,
    title: "College event",
    creatorId: adminStudent.id,
    audienceKind: "COLLEGE",
    audiencePath: [university.id, college.id],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.faculty,
    title: "Faculty event",
    creatorId: adminStudent.id,
    audienceKind: "FACULTY",
    audiencePath: [university.id, college.id, faculty.id],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.department,
    title: "Department event",
    creatorId: student.id,
    audienceKind: "DEPARTMENT",
    audiencePath: [university.id, college.id, faculty.id, department.id],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.level,
    title: "Level 300 event",
    creatorId: student.id,
    audienceKind: "LEVEL",
    audiencePath: [university.id, college.id, faculty.id, department.id],
    audienceLevels: [300],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.customDepartment,
    title: "Custom 200 and 300 event",
    creatorId: adminStudent.id,
    audienceKind: "CUSTOM",
    audiencePath: [university.id, college.id, faculty.id, department.id],
    audienceLevels: [200, 300],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.publicLevel,
    title: "University-wide 300 event",
    creatorId: adminStudent.id,
    audienceKind: "CUSTOM",
    audiencePath: ["PUBLIC"],
    audienceLevels: [300],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.communityPublic,
    title: "Public community event",
    creatorId: communityStaff.id,
    organiserKind: "COMMUNITY",
    communityId: publicCommunity.id,
    audienceKind: "COMMUNITY",
    audiencePath: [],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.communityRequestMember,
    title: "Request community member event",
    creatorId: communityStaff.id,
    organiserKind: "COMMUNITY",
    communityId: requestCommunity.id,
    audienceKind: "COMMUNITY",
    audiencePath: [],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.communityRequestOutsider,
    title: "Request community outsider event",
    creatorId: communityStaff.id,
    organiserKind: "COMMUNITY",
    communityId: inviteCommunity.id,
    audienceKind: "COMMUNITY",
    audiencePath: [],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.communityInvite,
    title: "Invite-only community event",
    creatorId: communityStaff.id,
    organiserKind: "COMMUNITY",
    communityId: inviteCommunity.id,
    audienceKind: "COMMUNITY",
    audiencePath: [],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.official,
    title: "Official account event",
    creatorId: officialStaff.id,
    organiserKind: "OFFICIAL",
    officialAccountId: officialAccount.id,
    audienceKind: "PUBLIC",
    audiencePath: ["PUBLIC"],
    startsAt: tomorrow,
    endsAt: tomorrowEnd,
  });
  await makeEvent({
    id: ids.today,
    title: "Today event",
    creatorId: student.id,
    audienceKind: "PUBLIC",
    audiencePath: ["PUBLIC"],
    startsAt: todayStart,
    endsAt: todayEnd,
    category: "TECH",
  });
  await makeEvent({
    id: ids.nextWeek,
    title: "Next week event",
    creatorId: student.id,
    audienceKind: "PUBLIC",
    audiencePath: ["PUBLIC"],
    startsAt: nextWeekStart,
    endsAt: nextWeekEnd,
  });
  await makeEvent({
    id: ids.past,
    title: "Past event",
    creatorId: student.id,
    audienceKind: "PUBLIC",
    audiencePath: ["PUBLIC"],
    startsAt: pastStart,
    endsAt: pastEnd,
  });
  await makeEvent({
    id: ids.live,
    title: "Live event",
    creatorId: student.id,
    audienceKind: "PUBLIC",
    audiencePath: ["PUBLIC"],
    startsAt: liveStart,
    endsAt: liveEnd,
  });
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("events hub visibility matrix", () => {
  it("lists every upcoming event the student may see in For you, sorted by start time", async () => {
    const result = await listEvents(insideViewer(), { tab: "for-you", limit: 30 });
    const visible = new Set(result.events.map((event) => event.id));
    expect([...visible].sort()).toEqual(
      [
        ids.public,
        ids.college,
        ids.faculty,
        ids.department,
        ids.level,
        ids.customDepartment,
        ids.publicLevel,
        ids.communityPublic,
        ids.communityRequestMember,
        ids.official,
        ids.today,
        ids.nextWeek,
        ids.live,
      ].sort(),
    );
    expect(visible.has(ids.past)).toBe(false);
    expect(visible.has(ids.communityInvite)).toBe(false);

    const starts = result.events.map((event) => new Date(event.startsAt).getTime());
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it("keeps narrower audiences out of an outside viewer's hub", async () => {
    const result = await listEvents(siblingViewer(), { tab: "for-you", limit: 30 });
    const visible = new Set(result.events.map((event) => event.id));
    expect(visible.has(ids.public)).toBe(true);
    expect(visible.has(ids.college)).toBe(true);
    expect(visible.has(ids.faculty)).toBe(true);
    expect(visible.has(ids.department)).toBe(false);
    expect(visible.has(ids.level)).toBe(false);
    expect(visible.has(ids.customDepartment)).toBe(false);
    // University-wide targeting by level still reaches this 300L viewer.
    expect(visible.has(ids.publicLevel)).toBe(true);

    const otherCollegeResult = await listEvents(otherCollegeViewer(), { tab: "for-you", limit: 30 });
    const otherVisible = new Set(otherCollegeResult.events.map((event) => event.id));
    expect(otherVisible.has(ids.public)).toBe(true);
    expect(otherVisible.has(ids.college)).toBe(false);
    expect(otherVisible.has(ids.faculty)).toBe(false);
    expect(otherVisible.has(ids.official)).toBe(true);
    expect(otherVisible.has(ids.publicLevel)).toBe(true);
  });

  it("matches level sets at the viewer's current level", async () => {
    const result = await listEvents(otherLevelViewer(), { tab: "for-you", limit: 30 });
    const visible = new Set(result.events.map((event) => event.id));
    expect(visible.has(ids.department)).toBe(true);
    expect(visible.has(ids.level)).toBe(false);
    expect(visible.has(ids.customDepartment)).toBe(true);
    expect(visible.has(ids.publicLevel)).toBe(false);
  });

  it("scopes community events by the community's privacy", async () => {
    const memberResult = await listEvents(insideViewer(), { tab: "for-you", limit: 30 });
    const memberVisible = new Set(memberResult.events.map((event) => event.id));
    expect(memberVisible.has(ids.communityPublic)).toBe(true);
    expect(memberVisible.has(ids.communityRequestMember)).toBe(true);
    expect(memberVisible.has(ids.communityInvite)).toBe(false);

    const outsiderResult = await listEvents(siblingViewer(), { tab: "for-you", limit: 30 });
    const outsiderVisible = new Set(outsiderResult.events.map((event) => event.id));
    expect(outsiderVisible.has(ids.communityPublic)).toBe(true);
    expect(outsiderVisible.has(ids.communityRequestMember)).toBe(false);
    expect(outsiderVisible.has(ids.communityInvite)).toBe(false);
  });

  it("agrees across For you, This week, Calendar, Happening now and the Pulse upcoming card", async () => {
    const thisWeek = await listEvents(insideViewer(), { tab: "this-week", limit: 30 });
    const thisWeekIds = new Set(thisWeek.events.map((event) => event.id));
    expect(thisWeekIds.has(ids.today)).toBe(true);
    expect(thisWeekIds.has(ids.public)).toBe(true);
    expect(thisWeekIds.has(ids.nextWeek)).toBe(false);
    expect(thisWeek.range).not.toBeNull();

    const now = new Date();
    const calendar = await listEvents(insideViewer(), {
      tab: "calendar",
      limit: 30,
      month: { year: now.getFullYear(), month: now.getMonth() + 1 },
    });
    const calendarIds = new Set(calendar.events.map((event) => event.id));
    expect(calendarIds.has(ids.today)).toBe(true);

    const happening = await getHappeningNow(insideViewer());
    const happeningIds = new Set(happening.map((event) => event.id));
    expect(happeningIds.has(ids.live)).toBe(true);
    expect(happeningIds.has(ids.public)).toBe(false);

    const upcoming = await getUpcomingEvent(insideViewer());
    expect(upcoming).not.toBeNull();
    expect(upcoming?.ended).toBe(false);
    expect(upcoming?.live).toBe(false);
  });

  it("filters by category without hiding other categories from other queries", async () => {
    const tech = await listEvents(insideViewer(), { tab: "for-you", category: "TECH", limit: 30 });
    expect(tech.events.map((event) => event.id)).toEqual([ids.today]);
    const all = await listEvents(insideViewer(), { tab: "for-you", limit: 30 });
    expect(all.events.length).toBeGreaterThan(1);
  });

  it("shows an RSVPed event in My events but never the past one in For you", async () => {
    __resetMemoryRateLimits();
    await rsvpEvent(insideViewer(), ids.public, "GOING");
    const mine = await getMyEvents(insideViewer(), "going");
    expect(mine.events.map((event) => event.id)).toContain(ids.public);
    const past = await getMyEvents(insideViewer(), "past");
    expect(past.events.map((event) => event.id)).not.toContain(ids.public);
  });

  it("never shows a removed event in My events or the For you hub, even with a stale RSVP", async () => {
    const removedId = `m-removed-${suffix}`;
    await makeEvent({
      id: removedId,
      title: "Removed event",
      creatorId: student.id,
      audienceKind: "PUBLIC",
      audiencePath: ["PUBLIC"],
      startsAt: new Date(Date.now() + 2 * DAY),
      endsAt: new Date(Date.now() + 2 * DAY + 2 * HOUR),
      status: "REMOVED",
    });
    await tenantDb(university.id).eventRsvp.create({
      data: {
        universityId: university.id,
        eventId: removedId,
        userId: student.id,
        status: "GOING",
      },
    });

    const hub = await listEvents(insideViewer(), { tab: "for-you", limit: 30 });
    expect(hub.events.map((event) => event.id)).not.toContain(removedId);
    const mine = await getMyEvents(insideViewer(), "going");
    expect(mine.events.map((event) => event.id)).not.toContain(removedId);
  });

  it("creates through the real student path and appears for a peer", async () => {
    __resetMemoryRateLimits();
    // A fresh creator, so the daily creation cap is not already consumed by
    // the fixture rows above.
    const created = await createEvent(peerViewer(), {
      title: "Created through the composer",
      description: "A real write-path check for the events hub.",
      category: "TECH",
      audienceKind: "PUBLIC",
      audiencePath: ["PUBLIC"],
      startsAt: new Date(Date.now() + 3 * DAY),
      endsAt: new Date(Date.now() + 3 * DAY + 2 * HOUR),
      venueName: "Test Hall",
    });
    const insideResult = await listEvents(insideViewer(), { tab: "for-you", limit: 30 });
    expect(insideResult.events.map((event) => event.id)).toContain(created.id);
    const outsideResult = await listEvents(outsideUniversityViewer(), { tab: "for-you", limit: 30 });
    expect(outsideResult.events.map((event) => event.id)).not.toContain(created.id);

    const createdLevel = await createEvent(peerViewer(), {
      title: "Created level event",
      description: "A real level write-path check.",
      category: "ACADEMIC",
      audienceKind: "LEVEL",
      audiencePath: [university.id, college.id, faculty.id, department.id],
      audienceLevels: [300],
      startsAt: new Date(Date.now() + 4 * DAY),
      endsAt: new Date(Date.now() + 4 * DAY + 2 * HOUR),
      venueName: "Test Hall",
    });
    const peerIds = (await listEvents(peerViewer(), { tab: "for-you", limit: 30 })).events.map((event) => event.id);
    const otherLevelIds = (await listEvents(otherLevelViewer(), { tab: "for-you", limit: 30 })).events.map(
      (event) => event.id,
    );
    expect(peerIds).toContain(createdLevel.id);
    expect(otherLevelIds).not.toContain(createdLevel.id);
  });
});
