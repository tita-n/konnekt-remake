import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import type { SocialViewer } from "@/lib/services/social";
import { createPost, getFeed, getHashtagPage } from "@/lib/services/posts";
import { getEventDetail } from "@/lib/services/events";
import { __resetMemoryRateLimits } from "@/lib/security/rate-limit";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const HOUR = 60 * 60 * 1000;

let university: { id: string };
let otherUniversity: { id: string };
let college: { id: string };
let faculty: { id: string };
let department: { id: string };
let siblingDepartment: { id: string };
let sharer: { id: string };
let inside: { id: string };
let outside: { id: string };
let stranger: { id: string };
let eventId = `share-event-${suffix}`;

function viewer(user: { id: string }, universityId: string, path: Array<string | number>, labels?: Partial<SocialViewer["labels"]>): SocialViewer {
  return {
    userId: user.id,
    universityId,
    studentPath: path,
    departmentId: String(path[path.length - 2]),
    level: Number(path[path.length - 1]),
    username: `u${user.id.slice(-6)}`,
    fullName: `Student ${user.id.slice(-4)}`,
    photoUrl: null,
    labels: { college: "College", faculty: "Faculty", department: "Department", ...labels },
    lineage: { college: "College", faculty: "Faculty", department: "Department" },
    accountAgeHours: 1000,
    interests: [],
    isUniversityStaff: false,
    isUniversityAdmin: false,
    isUniversityModerator: false,
    timezone: "Africa/Lagos",
    showEventAttendance: true,
  };
}

const insideViewer = () => viewer(inside, university.id, [university.id, college.id, faculty.id, department.id, 300]);
const outsideViewer = () =>
  viewer(outside, university.id, [university.id, college.id, faculty.id, siblingDepartment.id, 300]);
const sharerViewer = () => viewer(sharer, university.id, [university.id, college.id, faculty.id, department.id, 300]);
const strangerViewer = () =>
  viewer(stranger, otherUniversity.id, [otherUniversity.id, "other-dept", 300]);

beforeAll(async () => {
  university = await platformDb.university.create({
    data: {
      name: `Share ${suffix}`,
      shortName: "SHR",
      slug: `share-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`share-${suffix}.edu.ng`],
      labels: {},
      timezone: "Africa/Lagos",
    },
    select: { id: true },
  });
  otherUniversity = await platformDb.university.create({
    data: {
      name: `Other ${suffix}`,
      shortName: "OTH",
      slug: `other-${suffix}`,
      status: "ACTIVE",
      matricPattern: "^[A-Z]{3}/\\d{4}/\\d{3,4}$",
      studentEmailDomains: [`other-${suffix}.edu.ng`],
      labels: {},
      timezone: "Africa/Lagos",
    },
    select: { id: true },
  });
  college = await platformDb.academicNode.create({
    data: { universityId: university.id, type: "COLLEGE", name: "College", slug: `col-${suffix}`, path: "" },
    select: { id: true },
  });
  faculty = await platformDb.academicNode.create({
    data: { universityId: university.id, parentId: college.id, type: "FACULTY", name: "Faculty", slug: `fac-${suffix}`, path: college.id },
    select: { id: true },
  });
  department = await platformDb.academicNode.create({
    data: {
      universityId: university.id,
      parentId: faculty.id,
      type: "DEPARTMENT",
      name: "Department",
      slug: `dep-${suffix}`,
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
      name: "Sibling",
      slug: `sib-${suffix}`,
      path: `${college.id}/${faculty.id}`,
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
  const makeUser = (name: string, universityId: string, departmentId: string) =>
    platformDb.user.create({
      data: {
        ...base,
        universityId,
        email: `${name}-${suffix}@share-${suffix}.edu.ng`,
        username: `${name}${suffix}`.slice(0, 20),
        fullName: `${name} Student`,
        level: 300,
        departmentNodeId: departmentId,
      },
      select: { id: true },
    });
  sharer = await makeUser("sharer", university.id, department.id);
  inside = await makeUser("inside", university.id, department.id);
  outside = await makeUser("outside", university.id, siblingDepartment.id);
  stranger = await makeUser("stranger", otherUniversity.id, department.id);

  await tenantDb(university.id).event.create({
    data: {
      id: eventId,
      universityId: university.id,
      createdById: sharer.id,
      organiserKind: "USER",
      audienceKind: "DEPARTMENT",
      audiencePath: [university.id, college.id, faculty.id, department.id],
      title: `Secret Department Event ${suffix}`,
      description: "Only the department may see this event.",
      category: "MEETUP",
      startsAt: new Date(Date.now() + 2 * HOUR),
      endsAt: new Date(Date.now() + 4 * HOUR),
      timezone: "Africa/Lagos",
      venueName: "Department Hall",
      waitlistEnabled: true,
      checkInEnabled: true,
    },
  });
});

afterAll(async () => {
  await platformDb.$disconnect();
});

describe("sharing an event to the feed", () => {
  it("never leaks a narrower event to a viewer outside its audience", async () => {
    __resetMemoryRateLimits();
    const created = await createPost({
      viewer: sharerViewer(),
      type: "POST",
      body: "Come through #eventshare",
      audienceId: `university:${university.id}`,
      sharedEventId: eventId,
    });

    const insideFeed = await getFeed(insideViewer(), "all");
    const insidePost = insideFeed.posts.find((post) => post.id === created.id);
    expect(insidePost?.eventCard?.unavailable).toBe(false);
    expect(insidePost?.eventCard?.title).toBe(`Secret Department Event ${suffix}`);
    expect(insidePost?.eventCard?.venueName).toBe("Department Hall");

    const outsideFeed = await getFeed(outsideViewer(), "all");
    const outsidePost = outsideFeed.posts.find((post) => post.id === created.id);
    expect(outsidePost).toBeDefined();
    expect(outsidePost?.eventCard?.unavailable).toBe(true);
    expect(outsidePost?.eventCard?.title).toBe("");
    expect(outsidePost?.eventCard?.venueName).toBe("");
    expect(outsidePost?.eventCard?.coverUrl).toBeNull();
    // The whole serialized payload (what a client cache stores) must not carry
    // the event title through any field.
    expect(JSON.stringify(outsidePost)).not.toContain(`Secret Department Event ${suffix}`);

    const hashtag = await getHashtagPage(outsideViewer(), "eventshare", "latest");
    expect(hashtag).not.toBeNull();
    expect(hashtag!.posts.map((post) => post.id)).toContain(created.id);
    expect(JSON.stringify(hashtag!.posts)).not.toContain(`Secret Department Event ${suffix}`);
  });

  it("does not show the share post to a student at another university", async () => {
    const feed = await getFeed(strangerViewer(), "all");
    expect(feed.posts.every((post) => !post.body.includes("#eventshare"))).toBe(true);
  });

  it("counts one share per user per event per audience kind", async () => {
    const first = await createPost({
      viewer: insideViewer(),
      type: "POST",
      body: "Department share",
      audienceId: `department:${department.id}`,
      sharedEventId: eventId,
    });
    await expect(
      createPost({
        viewer: insideViewer(),
        type: "POST",
        body: "Department share again",
        audienceId: `department:${department.id}`,
        sharedEventId: eventId,
      }),
    ).rejects.toMatchObject({ status: 409 });

    // A different audience kind is a different share.
    const second = await createPost({
      viewer: insideViewer(),
      type: "POST",
      body: "University share",
      audienceId: `university:${university.id}`,
      sharedEventId: eventId,
    });
    expect(second.id).not.toBe(first.id);

    const detail = await getEventDetail(insideViewer(), eventId, { recordView: false });
    expect(detail.sharedByCount).toBe(3);
  });

  it("removing the share post leaves the event untouched", async () => {
    const share = await createPost({
      viewer: insideViewer(),
      type: "POST",
      body: "Temporary share",
      audienceId: `level:${department.id}:300`,
      sharedEventId: eventId,
    });
    await tenantDb(university.id).post.update({
      where: { id: share.id },
      data: { status: "REMOVED", removedAt: new Date(), moderationReason: "Test moderation." },
    });
    const feed = await getFeed(outsideViewer(), "all");
    expect(feed.posts.map((post) => post.id)).not.toContain(share.id);
    const detail = await getEventDetail(insideViewer(), eventId, { recordView: false });
    expect(detail.event.status).toBe("SCHEDULED");
    expect(detail.event.title).toBe(`Secret Department Event ${suffix}`);
  });

  it("rejects sharing a hidden or nonexistent event", async () => {
    await expect(
      createPost({
        viewer: strangerViewer(),
        type: "POST",
        body: "",
        audienceId: `university:${university.id}`,
        sharedEventId: eventId,
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      createPost({
        viewer: insideViewer(),
        type: "POST",
        body: "",
        audienceId: `university:${university.id}`,
        sharedEventId: `missing-${suffix}`,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
