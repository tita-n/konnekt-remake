import { hash } from "@node-rs/argon2";
import type { PrismaClient } from "@prisma/client";
import { base32Decode } from "../src/lib/auth/totp";
import { deriveBoxKey, sealSecretWithKey } from "../src/lib/security/secret-box-core";
import { NOVA_SLUG } from "./staging-bootstrap-lib";

/**
 * Staging-only QA fixture lifecycle. Nothing here creates a platform admin,
 * sends email or returns/logs a password or TOTP secret. The fixture email
 * addresses are synthetic; any application mail triggered while using the QA
 * accounts is redirected by the staging environment's EMAIL_REDIRECT_TO.
 */

export const LAKESIDE_QA_SLUG = "qa-lakeside-university";
export const QA_EMAIL_DOMAIN = "qa.konnekt.test";
export const QA_USERNAME_PREFIX = "qa_";
export const QA_SLUG_PREFIX = "qa-";
export const QA_TITLE_PREFIX = "QA- ";
export const QA_POST_KEY_PREFIX = "staging-qa:";
export const QA_EVENT_ID_PREFIX = "staging-qa-";
export const QA_ANNOUNCEMENT_ID_PREFIX = "staging-qa-";
export const QA_PASSWORD_MIN_LENGTH = 12;

const PRODUCTION_MARKERS = ["VERCEL_ENV", "APP_ENV", "KONNEKT_ENV", "ENVIRONMENT"] as const;

function productionMarker(env: Record<string, string | undefined>): string | null {
  for (const key of PRODUCTION_MARKERS) {
    const value = env[key]?.trim().toLowerCase();
    if (value === "production" || value === "prod") return key;
  }
  return null;
}

function assertStagingBase(
  env: Record<string, string | undefined>,
  purpose: string,
  required: string[],
): void {
  if (env.DEPLOY_ENVIRONMENT !== "staging") {
    throw new Error(`Refusing ${purpose}: DEPLOY_ENVIRONMENT must be exactly 'staging'.`);
  }
  const marker = productionMarker(env);
  if (marker) {
    throw new Error(`Refusing ${purpose}: ${marker} indicates production.`);
  }
  for (const name of required) {
    if (!env[name]?.trim()) throw new Error(`Refusing ${purpose}: ${name} is required.`);
  }
  if (!/^https:\/\//i.test(env.APP_URL!.trim())) {
    throw new Error(`Refusing ${purpose}: APP_URL must be an https:// URL.`);
  }
}

export function assertStagingQaFixtureEnvironment(env: Record<string, string | undefined>): void {
  assertStagingBase(env, "staging QA fixtures", [
    "APP_URL",
    "DATABASE_URL",
    "EMAIL_REDIRECT_TO",
    "AUTH_SECRET",
    "STAGING_QA_PASSWORD",
    "STAGING_QA_TOTP_SECRET",
  ]);
  if (env.STAGING_QA_PASSWORD!.length < QA_PASSWORD_MIN_LENGTH) {
    throw new Error(
      `Refusing staging QA fixtures: STAGING_QA_PASSWORD must be at least ${QA_PASSWORD_MIN_LENGTH} characters.`,
    );
  }
  const secret = env.STAGING_QA_TOTP_SECRET!.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z2-7]+=*$/.test(secret) || base32Decode(secret).length < 20) {
    throw new Error(
      "Refusing staging QA fixtures: STAGING_QA_TOTP_SECRET must be a base32 secret of at least 20 bytes.",
    );
  }
}

export function assertStagingQaCleanupEnvironment(env: Record<string, string | undefined>): void {
  assertStagingBase(env, "staging QA cleanup", ["APP_URL", "DATABASE_URL"]);
}

interface QaFixtureCounts {
  students: number;
  reviewer: number;
  moderator: number;
  officer: number;
  universityAdmin: number;
  communities: number;
  officialAccounts: number;
  announcements: number;
  events: number;
  eventRsvps: number;
  posts: number;
}

export interface QaFixtureResult {
  novaUniversityId: string;
  lakesideUniversityId: string;
  counts: QaFixtureCounts;
}

interface QaFixtureInput {
  password: string;
  totpSecret: string;
  authSecret: string;
  now?: Date;
}

interface CleanupResult {
  deleted: {
    announcements: number;
    events: number;
    posts: number;
    officialAccounts: number;
    communities: number;
    users: number;
    academicNodes: number;
    universities: number;
  };
  retained: {
    usersWithAuditHistory: number;
    universitiesWithUsers: number;
  };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function passwordHash(password: string): Promise<string> {
  return hash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });
}

async function ensureNovaDepartment(
  db: PrismaClient,
  universityId: string,
  label: string,
): Promise<{ id: string; name: string; level: number }> {
  const existing = await db.academicNode.findFirst({
    where: { universityId, type: "DEPARTMENT", isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true },
  });
  if (existing) return { id: existing.id, name: existing.name, level: 300 };

  const node = await db.academicNode.upsert({
    where: {
      universityId_parentPath_slug: {
        universityId,
        parentPath: "",
        slug: "qa-department",
      },
    },
    update: { name: `${label} Department`, type: "DEPARTMENT", isActive: true, levels: [100, 200, 300, 400] },
    create: {
      universityId,
      parentId: null,
      type: "DEPARTMENT",
      name: `${label} Department`,
      slug: "qa-department",
      path: "",
      parentPath: "",
      levels: [100, 200, 300, 400],
    },
    select: { id: true, name: true },
  });
  return { id: node.id, name: node.name, level: 300 };
}

async function ensureNovaCollege(
  db: PrismaClient,
  universityId: string,
  label: string,
): Promise<string> {
  const existing = await db.academicNode.findFirst({
    where: { universityId, type: "COLLEGE", parentId: null, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (existing) return existing.id;

  const node = await db.academicNode.upsert({
    where: {
      universityId_parentPath_slug: {
        universityId,
        parentPath: "",
        slug: "qa-college-1",
      },
    },
    update: { name: `${label} College 1`, type: "COLLEGE", isActive: true },
    create: {
      universityId,
      parentId: null,
      type: "COLLEGE",
      name: `${label} College 1`,
      slug: "qa-college-1",
      path: "",
      parentPath: "",
    },
    select: { id: true },
  });
  return node.id;
}

async function ensureRole(
  db: PrismaClient,
  input: {
    userId: string;
    universityId: string;
    role: "REVIEWER" | "MODERATOR" | "OFFICER" | "UNIVERSITY_ADMIN";
    scopeNodeId?: string | null;
    grantedBy?: string | null;
  },
): Promise<void> {
  const existing = await db.roleAssignment.findFirst({
    where: {
      userId: input.userId,
      universityId: input.universityId,
      role: input.role,
      scopeNodeId: input.scopeNodeId ?? null,
    },
    select: { id: true },
  });
  if (existing) return;
  await db.roleAssignment.create({
    data: {
      userId: input.userId,
      universityId: input.universityId,
      role: input.role,
      scopeNodeId: input.scopeNodeId ?? null,
      grantedBy: input.grantedBy ?? null,
    },
  });
}

interface AccountInput {
  universityId: string;
  email: string;
  username: string;
  fullName: string;
  bio: string;
  matricNumber: string;
  level: number;
  departmentNodeId: string;
  passwordHash: string;
  now: Date;
  consentPolicyVersion: string;
}

async function ensureVerifiedAccount(db: PrismaClient, input: AccountInput): Promise<{ id: string }> {
  const aged = new Date(input.now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const data = {
    universityId: input.universityId,
    emailVerified: true,
    username: input.username,
    passwordHash: input.passwordHash,
    fullName: input.fullName,
    bio: input.bio,
    status: "VERIFIED" as const,
    matricNumber: input.matricNumber,
    matricNormalized: input.matricNumber.toUpperCase(),
    departmentNodeId: input.departmentNodeId,
    level: input.level,
    interests: ["QA"],
    consentPolicyVersion: input.consentPolicyVersion,
    consentAcceptedAt: aged,
    createdAt: aged,
    verifiedAt: input.now,
    onboardingCompletedAt: aged,
    deletedRequestedAt: null,
    purgeAfter: null,
    suspendedUntil: null,
    flaggedForReviewAt: null,
  };
  return db.user.upsert({
    where: { email: input.email },
    update: data,
    create: {
      ...data,
      email: input.email,
    },
    select: { id: true },
  });
}

async function ensureLakesideUniversity(db: PrismaClient): Promise<{ id: string }> {
  const university = await db.university.upsert({
    where: { slug: LAKESIDE_QA_SLUG },
    update: {
      name: "QA- Lakeside University",
      shortName: "QA- Lakeside",
      status: "ACTIVE",
      accentColor: "#0F766E",
      studentEmailDomains: ["student.lakeside-qa.edu.ng", "lakeside-qa.edu.ng"],
      idCardEnabled: true,
      vouchingEnabled: true,
      matricPattern: "^[A-Z]{2,4}/\\d{4}/\\d{3,4}$",
      labels: { college: "College", faculty: "Faculty", department: "Department" },
      featureFlags: { campusVoice: false, communities: true, events: true, messaging: false },
      timezone: "Africa/Lagos",
    },
    create: {
      name: "QA- Lakeside University",
      shortName: "QA- Lakeside",
      slug: LAKESIDE_QA_SLUG,
      status: "ACTIVE",
      accentColor: "#0F766E",
      studentEmailDomains: ["student.lakeside-qa.edu.ng", "lakeside-qa.edu.ng"],
      idCardEnabled: true,
      vouchingEnabled: true,
      matricPattern: "^[A-Z]{2,4}/\\d{4}/\\d{3,4}$",
      labels: { college: "College", faculty: "Faculty", department: "Department" },
      featureFlags: { campusVoice: false, communities: true, events: true, messaging: false },
      timezone: "Africa/Lagos",
    },
    select: { id: true },
  });

  const college = await db.academicNode.upsert({
    where: {
      universityId_parentPath_slug: { universityId: university.id, parentPath: "", slug: "college-1" },
    },
    update: { name: "College 1", type: "COLLEGE", isActive: true },
    create: {
      universityId: university.id,
      parentId: null,
      type: "COLLEGE",
      name: "College 1",
      slug: "college-1",
      path: "",
      parentPath: "",
      sortOrder: 0,
    },
    select: { id: true },
  });
  const collegePath = college.id;
  const faculty = await db.academicNode.upsert({
    where: {
      universityId_parentPath_slug: { universityId: university.id, parentPath: collegePath, slug: "faculty-of-science" },
    },
    update: { name: "Faculty of Science", type: "FACULTY", isActive: true },
    create: {
      universityId: university.id,
      parentId: college.id,
      type: "FACULTY",
      name: "Faculty of Science",
      slug: "faculty-of-science",
      path: collegePath,
      parentPath: collegePath,
      sortOrder: 0,
    },
    select: { id: true },
  });
  const facultyPath = `${collegePath}/${faculty.id}`;
  await db.academicNode.upsert({
    where: {
      universityId_parentPath_slug: {
        universityId: university.id,
        parentPath: facultyPath,
        slug: "computer-science",
      },
    },
    update: { name: "Computer Science", type: "DEPARTMENT", isActive: true, levels: [100, 200, 300, 400] },
    create: {
      universityId: university.id,
      parentId: faculty.id,
      type: "DEPARTMENT",
      name: "Computer Science",
      slug: "computer-science",
      path: facultyPath,
      parentPath: facultyPath,
      levels: [100, 200, 300, 400],
    },
  });
  return university;
}

export async function createStagingQaFixtures(
  db: PrismaClient,
  input: QaFixtureInput,
): Promise<QaFixtureResult> {
  const now = input.now ?? new Date();
  if (input.password.length < QA_PASSWORD_MIN_LENGTH) {
    throw new Error(`STAGING_QA_PASSWORD must be at least ${QA_PASSWORD_MIN_LENGTH} characters.`);
  }
  const totpSecret = input.totpSecret.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z2-7]+=*$/.test(totpSecret) || base32Decode(totpSecret).length < 20) {
    throw new Error("STAGING_QA_TOTP_SECRET must be a base32 secret of at least 20 bytes.");
  }
  if (!input.authSecret) throw new Error("AUTH_SECRET is required.");

  const nova = await db.university.findUnique({ where: { slug: NOVA_SLUG }, select: { id: true, policyVersion: true } });
  if (!nova) {
    throw new Error("Nova University is missing. Run the Staging bootstrap workflow before QA fixtures.");
  }
  const lakeside = await ensureLakesideUniversity(db);
  const department = await ensureNovaDepartment(db, nova.id, QA_TITLE_PREFIX.trim());
  const collegeId = await ensureNovaCollege(db, nova.id, QA_TITLE_PREFIX.trim());
  const password = await passwordHash(input.password);

  const account = (values: {
    key: string;
    label: string;
    username: string;
    matric: string;
    level: number;
  }) =>
    ensureVerifiedAccount(db, {
      universityId: nova.id,
      email: `qa-${values.key}@${QA_EMAIL_DOMAIN}`,
      username: `qa_${values.username}`,
      fullName: `${QA_TITLE_PREFIX}${values.label}`,
      bio: `Staging QA fixture account: ${values.label}.`,
      matricNumber: values.matric,
      level: values.level,
      departmentNodeId: department.id,
      passwordHash: password,
      now,
      consentPolicyVersion: nova.policyVersion,
    });

  const students = [];
  for (let index = 0; index < 4; index += 1) {
    const letter = String.fromCharCode(65 + index);
    students.push(
      await account({
        key: `student-${letter.toLowerCase()}`,
        label: `Student ${letter}`,
        username: `student_${letter.toLowerCase()}`,
        matric: `QA/2026/100${index + 1}`,
        level: 100 + index * 100,
      }),
    );
  }
  const reviewer = await account({
    key: "reviewer",
    label: "Reviewer",
    username: "reviewer",
    matric: "QA/2026/2001",
    level: 400,
  });
  const moderator = await account({
    key: "moderator",
    label: "Moderator",
    username: "moderator",
    matric: "QA/2026/2002",
    level: 400,
  });
  const officer = await account({
    key: "college-1-officer",
    label: "College 1 Officer",
    username: "college1_officer",
    matric: "QA/2026/2003",
    level: 300,
  });
  const universityAdmin = await account({
    key: "university-admin",
    label: "University Admin",
    username: "university_admin",
    matric: "QA/2026/2004",
    level: 400,
  });

  await ensureRole(db, { userId: reviewer.id, universityId: nova.id, role: "REVIEWER" });
  await ensureRole(db, { userId: moderator.id, universityId: nova.id, role: "MODERATOR" });
  await ensureRole(db, {
    userId: officer.id,
    universityId: nova.id,
    role: "OFFICER",
    scopeNodeId: collegeId,
  });
  await ensureRole(db, {
    userId: universityAdmin.id,
    universityId: nova.id,
    role: "UNIVERSITY_ADMIN",
    grantedBy: null,
  });

  const mfaKey = deriveBoxKey(input.authSecret);
  await db.adminMfa.upsert({
    where: { userId: universityAdmin.id },
    update: { secret: sealSecretWithKey(totpSecret, mfaKey), confirmedAt: now },
    create: { userId: universityAdmin.id, secret: sealSecretWithKey(totpSecret, mfaKey), confirmedAt: now },
  });

  const communitySpecs = [
    { slug: "qa-community-1", name: "QA- Community 1", category: "ACADEMIC" as const, privacy: "PUBLIC" as const },
    { slug: "qa-community-2", name: "QA- Community 2", category: "TECH" as const, privacy: "PUBLIC" as const },
    { slug: "qa-community-3", name: "QA- Community 3", category: "SPORTS" as const, privacy: "REQUEST" as const },
    { slug: "qa-community-4", name: "QA- Community 4", category: "ARTS" as const, privacy: "INVITE_ONLY" as const },
  ];
  const communities = [];
  for (const spec of communitySpecs) {
    const community = await db.community.upsert({
      where: { universityId_slug: { universityId: nova.id, slug: spec.slug } },
      update: {
        name: spec.name,
        nameNormalized: slugify(spec.name),
        description: `Staging QA fixture ${spec.name}.`,
        category: spec.category,
        privacy: spec.privacy,
        status: "ACTIVE",
        createdById: universityAdmin.id,
        allowMemberUploads: false,
        allowMemberEvents: true,
        archivedAt: null,
        suspendedAt: null,
        deletedAt: null,
        purgeAfter: null,
      },
      create: {
        universityId: nova.id,
        name: spec.name,
        nameNormalized: slugify(spec.name),
        slug: spec.slug,
        description: `Staging QA fixture ${spec.name}.`,
        category: spec.category,
        privacy: spec.privacy,
        status: "ACTIVE",
        createdById: universityAdmin.id,
        allowMemberEvents: true,
      },
      select: { id: true, slug: true },
    });
    communities.push(community);
    const members = [
      { id: universityAdmin.id, role: "OWNER" as const },
      ...students.map((student) => ({ id: student.id, role: "MEMBER" as const })),
    ];
    for (const member of members) {
      await db.communityMember.upsert({
        where: { communityId_userId: { communityId: community.id, userId: member.id } },
        update: { role: member.role, status: "ACTIVE", bannedById: null, bannedReason: null, mutedUntil: null },
        create: {
          universityId: nova.id,
          communityId: community.id,
          userId: member.id,
          role: member.role,
          status: "ACTIVE",
        },
      });
    }
    await db.community.update({
      where: { id: community.id },
      data: { memberCount: members.length, lastActivityAt: now },
    });
  }

  const official = await db.officialAccount.upsert({
    where: { universityId_slug: { universityId: nova.id, slug: "qa-ict-office" } },
    update: {
      name: "ICT Office",
      nameNormalized: "ictoffice",
      category: "ICT",
      description: "Staging QA official account for the ICT Office.",
      status: "ACTIVE",
    },
    create: {
      universityId: nova.id,
      name: "ICT Office",
      nameNormalized: "ictoffice",
      slug: "qa-ict-office",
      category: "ICT",
      description: "Staging QA official account for the ICT Office.",
      status: "ACTIVE",
    },
    select: { id: true },
  });
  await db.officialAccountStaff.upsert({
    where: { officialAccountId_userId: { officialAccountId: official.id, userId: universityAdmin.id } },
    update: { canPublishCritical: true },
    create: {
      universityId: nova.id,
      officialAccountId: official.id,
      userId: universityAdmin.id,
      canPublishCritical: true,
    },
  });

  const announcementSpecs = [
    {
      id: "staging-qa-announcement-1",
      title: "QA- ICT Office maintenance window",
      body: "Staging QA notice: the student portal has a planned maintenance window tonight.",
      critical: true,
      publishedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
    },
    {
      id: "staging-qa-announcement-2",
      title: "QA- ICT Office portal guide",
      body: "Staging QA notice: use your student email to sign in and reset your password.",
      critical: false,
      publishedAt: new Date(now.getTime() - 60 * 60 * 1000),
    },
  ];
  for (const spec of announcementSpecs) {
    await db.announcement.upsert({
      where: { id: spec.id },
      update: {
        universityId: nova.id,
        officialAccountId: official.id,
        authorId: universityAdmin.id,
        category: "ICT",
        title: spec.title,
        body: spec.body,
        critical: spec.critical,
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
        audienceLevels: [],
        status: "PUBLISHED",
        publishAt: spec.publishedAt,
        publishedAt: spec.publishedAt,
        archivedAt: null,
      },
      create: {
        id: spec.id,
        universityId: nova.id,
        officialAccountId: official.id,
        authorId: universityAdmin.id,
        category: "ICT",
        title: spec.title,
        body: spec.body,
        critical: spec.critical,
        audienceKind: "PUBLIC",
        audiencePath: ["PUBLIC"],
        audienceLevels: [],
        status: "PUBLISHED",
        publishAt: spec.publishedAt,
        publishedAt: spec.publishedAt,
      },
    });
  }

  const hours = (value: number) => new Date(now.getTime() + value * 60 * 60 * 1000);
  const eventSpecs = [
    {
      id: "staging-qa-event-live",
      title: "QA- Live Campus Tech Talk",
      description: "Staging QA live event, currently in progress.",
      category: "TECH" as const,
      startsAt: hours(-1),
      endsAt: hours(2),
      venueName: "QA- Main Hall",
      capacity: 50,
      waitlistEnabled: true,
      organiserKind: "USER" as const,
      communityId: null,
      officialAccountId: null,
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      going: [students[0]!.id],
      waitlisted: [] as string[],
    },
    {
      id: "staging-qa-event-full",
      title: "QA- Full Waitlist Workshop",
      description: "Staging QA full event with one going attendee and a waitlisted student.",
      category: "ACADEMIC" as const,
      startsAt: hours(48),
      endsAt: hours(50),
      venueName: "QA- Workshop Room",
      capacity: 1,
      waitlistEnabled: true,
      organiserKind: "USER" as const,
      communityId: null,
      officialAccountId: null,
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      going: [students[0]!.id],
      waitlisted: [students[1]!.id],
    },
    {
      id: "staging-qa-event-community",
      title: "QA- Community 1 Meetup",
      description: "Staging QA community-only event for Community 1 members.",
      category: "MEETUP" as const,
      startsAt: hours(72),
      endsAt: hours(74),
      venueName: "QA- Community Hall",
      capacity: 30,
      waitlistEnabled: false,
      organiserKind: "COMMUNITY" as const,
      communityId: communities[0]!.id,
      officialAccountId: null,
      audienceKind: "COMMUNITY" as const,
      audiencePath: [],
      going: [students[1]!.id],
      waitlisted: [] as string[],
    },
    {
      id: "staging-qa-event-official",
      title: "QA- ICT Office Open Day",
      description: "Staging QA official-account event hosted by the ICT Office.",
      category: "SEMINAR" as const,
      startsAt: hours(96),
      endsAt: hours(98),
      venueName: "QA- ICT Centre",
      capacity: 80,
      waitlistEnabled: true,
      organiserKind: "OFFICIAL" as const,
      communityId: null,
      officialAccountId: official.id,
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      going: [students[2]!.id],
      waitlisted: [] as string[],
    },
    {
      id: "staging-qa-event-sports",
      title: "QA- Inter-Faculty Sports",
      description: "Staging QA sports event.",
      category: "SPORTS" as const,
      startsAt: hours(120),
      endsAt: hours(123),
      venueName: "QA- Sports Field",
      capacity: null,
      waitlistEnabled: false,
      organiserKind: "USER" as const,
      communityId: null,
      officialAccountId: null,
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      going: [] as string[],
      waitlisted: [] as string[],
    },
    {
      id: "staging-qa-event-seminar",
      title: "QA- Research Seminar",
      description: "Staging QA research seminar.",
      category: "SEMINAR" as const,
      startsAt: hours(144),
      endsAt: hours(146),
      venueName: "QA- Lecture Theatre",
      capacity: 40,
      waitlistEnabled: false,
      organiserKind: "USER" as const,
      communityId: null,
      officialAccountId: null,
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      going: [] as string[],
      waitlisted: [] as string[],
    },
  ];
  let eventRsvps = 0;
  for (const spec of eventSpecs) {
    await db.event.upsert({
      where: { id: spec.id },
      update: {
        universityId: nova.id,
        createdById: universityAdmin.id,
        organiserKind: spec.organiserKind,
        communityId: spec.communityId,
        officialAccountId: spec.officialAccountId,
        audienceKind: spec.audienceKind,
        audiencePath: spec.audiencePath,
        audienceLevels: [],
        title: spec.title,
        description: spec.description,
        category: spec.category,
        startsAt: spec.startsAt,
        endsAt: spec.endsAt,
        timezone: "Africa/Lagos",
        venueName: spec.venueName,
        capacity: spec.capacity,
        waitlistEnabled: spec.waitlistEnabled,
        checkInEnabled: true,
        allowOutsideSharing: false,
        status: "SCHEDULED",
        cancelReason: null,
        cancelledAt: null,
        goingCount: spec.going.length,
        waitlistCount: spec.waitlisted.length,
      },
      create: {
        id: spec.id,
        universityId: nova.id,
        createdById: universityAdmin.id,
        organiserKind: spec.organiserKind,
        communityId: spec.communityId,
        officialAccountId: spec.officialAccountId,
        audienceKind: spec.audienceKind,
        audiencePath: spec.audiencePath,
        audienceLevels: [],
        title: spec.title,
        description: spec.description,
        category: spec.category,
        startsAt: spec.startsAt,
        endsAt: spec.endsAt,
        timezone: "Africa/Lagos",
        venueName: spec.venueName,
        capacity: spec.capacity,
        waitlistEnabled: spec.waitlistEnabled,
        checkInEnabled: true,
        allowOutsideSharing: false,
        status: "SCHEDULED",
        goingCount: spec.going.length,
        waitlistCount: spec.waitlisted.length,
      },
    });
    await db.eventRsvp.deleteMany({
      where: {
        eventId: spec.id,
        userId: {
          notIn: [...spec.going, ...spec.waitlisted],
        },
      },
    });
    for (const userId of spec.going) {
      await db.eventRsvp.upsert({
        where: { eventId_userId: { eventId: spec.id, userId } },
        update: {
          universityId: nova.id,
          status: "GOING",
          waitlistPosition: null,
          cancelledAt: null,
          promotedAt: null,
        },
        create: { universityId: nova.id, eventId: spec.id, userId, status: "GOING" },
      });
      eventRsvps += 1;
    }
    for (const [index, userId] of spec.waitlisted.entries()) {
      await db.eventRsvp.upsert({
        where: { eventId_userId: { eventId: spec.id, userId } },
        update: {
          universityId: nova.id,
          status: "WAITLISTED",
          waitlistPosition: index + 1,
          cancelledAt: null,
          promotedAt: null,
        },
        create: {
          universityId: nova.id,
          eventId: spec.id,
          userId,
          status: "WAITLISTED",
          waitlistPosition: index + 1,
        },
      });
      eventRsvps += 1;
    }
  }

  const departmentPath = [nova.id, department.id];
  const postSpecs = [
    {
      key: "staging-qa:post-1",
      authorId: students[0]!.id,
      body: "QA- Student A says hello from the staging QA fixtures.",
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      audienceLevels: [] as number[],
      communityId: null as string | null,
    },
    {
      key: "staging-qa:post-2",
      authorId: students[1]!.id,
      body: "QA- Student B shares a department update.",
      audienceKind: "DEPARTMENT" as const,
      audiencePath: departmentPath,
      audienceLevels: [] as number[],
      communityId: null as string | null,
    },
    {
      key: "staging-qa:post-3",
      authorId: students[2]!.id,
      body: "QA- Student C is looking for study partners.",
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      audienceLevels: [] as number[],
      communityId: null as string | null,
    },
    {
      key: "staging-qa:post-4",
      authorId: students[3]!.id,
      body: "QA- Student D posted a campus question update.",
      audienceKind: "PUBLIC" as const,
      audiencePath: ["PUBLIC"],
      audienceLevels: [] as number[],
      communityId: null as string | null,
    },
    {
      key: "staging-qa:post-5",
      authorId: students[0]!.id,
      body: "QA- Community 1: kickoff post for the staging QA community.",
      audienceKind: "COMMUNITY" as const,
      audiencePath: [] as string[],
      audienceLevels: [] as number[],
      communityId: communities[0]!.id,
    },
    {
      key: "staging-qa:post-6",
      authorId: students[1]!.id,
      body: "QA- Community 2: build notes for the staging QA community.",
      audienceKind: "COMMUNITY" as const,
      audiencePath: [] as string[],
      audienceLevels: [] as number[],
      communityId: communities[1]!.id,
    },
  ];
  for (const spec of postSpecs) {
    await db.post.upsert({
      where: { idempotencyKey: spec.key },
      update: {
        universityId: nova.id,
        authorId: spec.authorId,
        type: "POST",
        body: spec.body,
        audiencePath: spec.audiencePath,
        audienceLevels: spec.audienceLevels,
        audienceKind: spec.audienceKind,
        communityId: spec.communityId,
        status: "ACTIVE",
        removedAt: null,
        moderationReason: null,
      },
      create: {
        universityId: nova.id,
        authorId: spec.authorId,
        type: "POST",
        body: spec.body,
        audiencePath: spec.audiencePath,
        audienceLevels: spec.audienceLevels,
        audienceKind: spec.audienceKind,
        communityId: spec.communityId,
        status: "ACTIVE",
        idempotencyKey: spec.key,
      },
    });
  }
  for (const community of communities) {
    const postCount = await db.post.count({
      where: { universityId: nova.id, communityId: community.id, status: "ACTIVE" },
    });
    await db.community.update({
      where: { id: community.id },
      data: { postCount, lastActivityAt: now },
    });
  }

  const counts: QaFixtureCounts = {
    students: students.length,
    reviewer: 1,
    moderator: 1,
    officer: 1,
    universityAdmin: 1,
    communities: communities.length,
    officialAccounts: 1,
    announcements: announcementSpecs.length,
    events: eventSpecs.length,
    eventRsvps,
    posts: postSpecs.length,
  };

  await db.auditLog.create({
    data: {
      actorId: null,
      universityId: nova.id,
      action: "staging.qa_fixtures",
      targetType: "StagingQaFixtures",
      targetId: null,
      metadata: { ...counts },
    },
  });

  return {
    novaUniversityId: nova.id,
    lakesideUniversityId: lakeside.id,
    counts,
  };
}

async function deleteAcademicNodesDeepestFirst(db: PrismaClient, nodes: Array<{ id: string; path: string }>): Promise<number> {
  let deleted = 0;
  const ordered = [...nodes].sort((a, b) => b.path.length - a.path.length);
  for (const node of ordered) {
    const result = await db.academicNode.deleteMany({ where: { id: node.id } });
    deleted += result.count;
  }
  return deleted;
}

export async function cleanupStagingQaFixtures(db: PrismaClient): Promise<CleanupResult> {
  const fixtureOfficialAccounts = await db.officialAccount.findMany({
    where: {
      OR: [{ slug: { startsWith: QA_SLUG_PREFIX } }, { name: { startsWith: QA_TITLE_PREFIX } }],
    },
    select: { id: true },
  });
  const officialIds = fixtureOfficialAccounts.map((row) => row.id);

  const fixtureCommunities = await db.community.findMany({
    where: {
      OR: [{ slug: { startsWith: QA_SLUG_PREFIX } }, { name: { startsWith: QA_TITLE_PREFIX } }],
    },
    select: { id: true },
  });
  const communityIds = fixtureCommunities.map((row) => row.id);

  const fixtureUsers = await db.user.findMany({
    where: {
      OR: [
        { email: { endsWith: `@${QA_EMAIL_DOMAIN}` } },
        { AND: [{ username: { startsWith: QA_USERNAME_PREFIX } }, { fullName: { startsWith: QA_TITLE_PREFIX } }] },
      ],
    },
    select: { id: true },
  });
  const userIds = fixtureUsers.map((row) => row.id);

  const fixtureEvents = await db.event.findMany({
    where: {
      OR: [
        { title: { startsWith: QA_TITLE_PREFIX } },
        { id: { startsWith: QA_EVENT_ID_PREFIX } },
        ...(communityIds.length ? [{ communityId: { in: communityIds } }] : []),
        ...(officialIds.length ? [{ officialAccountId: { in: officialIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const eventIds = fixtureEvents.map((row) => row.id);

  const fixtureAnnouncements = await db.announcement.findMany({
    where: {
      OR: [
        { title: { startsWith: QA_TITLE_PREFIX } },
        { id: { startsWith: QA_ANNOUNCEMENT_ID_PREFIX } },
        ...(officialIds.length ? [{ officialAccountId: { in: officialIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const announcementIds = fixtureAnnouncements.map((row) => row.id);

  const fixturePosts = await db.post.findMany({
    where: {
      OR: [
        { body: { startsWith: QA_TITLE_PREFIX } },
        { idempotencyKey: { startsWith: QA_POST_KEY_PREFIX } },
        ...(communityIds.length ? [{ communityId: { in: communityIds } }] : []),
        ...(eventIds.length ? [{ sharedEventId: { in: eventIds } }] : []),
        ...(userIds.length ? [{ authorId: { in: userIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const postIds = fixturePosts.map((row) => row.id);

  const deleted = {
    announcements: 0,
    events: 0,
    posts: 0,
    officialAccounts: 0,
    communities: 0,
    users: 0,
    academicNodes: 0,
    universities: 0,
  };

  if (postIds.length) {
    deleted.posts = (await db.post.deleteMany({ where: { id: { in: postIds } } })).count;
  }
  if (announcementIds.length) {
    deleted.announcements = (await db.announcement.deleteMany({ where: { id: { in: announcementIds } } })).count;
  }
  if (officialIds.length) {
    deleted.officialAccounts = (await db.officialAccount.deleteMany({ where: { id: { in: officialIds } } })).count;
  }
  if (eventIds.length) {
    deleted.events = (await db.event.deleteMany({ where: { id: { in: eventIds } } })).count;
  }
  if (communityIds.length) {
    deleted.communities = (await db.community.deleteMany({ where: { id: { in: communityIds } } })).count;
  }

  let retainedUsersWithAuditHistory = 0;
  if (userIds.length) {
    const auditActors = await db.auditLog.findMany({
      where: { actorId: { in: userIds } },
      select: { actorId: true },
      distinct: ["actorId"],
    });
    const retained = new Set(auditActors.map((row) => row.actorId).filter((id): id is string => Boolean(id)));
    retainedUsersWithAuditHistory = retained.size;
    const deletable = userIds.filter((id) => !retained.has(id));
    if (deletable.length) {
      deleted.users = (await db.user.deleteMany({ where: { id: { in: deletable } } })).count;
    }
  }

  const nova = await db.university.findUnique({ where: { slug: NOVA_SLUG }, select: { id: true } });
  if (nova) {
    const qaNodes = await db.academicNode.findMany({
      where: {
        universityId: nova.id,
        OR: [{ slug: { startsWith: QA_SLUG_PREFIX } }, { name: { startsWith: QA_TITLE_PREFIX } }],
      },
      select: { id: true, path: true },
    });
    if (qaNodes.length) deleted.academicNodes += await deleteAcademicNodesDeepestFirst(db, qaNodes);
  }

  let retainedUniversitiesWithUsers = 0;
  const lakeside = await db.university.findUnique({
    where: { slug: LAKESIDE_QA_SLUG },
    select: { id: true },
  });
  if (lakeside) {
    const remainingUsers = await db.user.count({ where: { universityId: lakeside.id } });
    if (remainingUsers > 0) {
      retainedUniversitiesWithUsers = 1;
    } else {
      const nodes = await db.academicNode.findMany({
        where: { universityId: lakeside.id },
        select: { id: true, path: true },
      });
      deleted.academicNodes += await deleteAcademicNodesDeepestFirst(db, nodes);
      deleted.universities = (await db.university.deleteMany({ where: { id: lakeside.id } })).count;
    }
  }

  const retained = {
    usersWithAuditHistory: retainedUsersWithAuditHistory,
    universitiesWithUsers: retainedUniversitiesWithUsers,
  };
  const summary: CleanupResult = { deleted, retained };

  await db.auditLog.create({
    data: {
      actorId: null,
      universityId: null,
      action: "staging.qa_cleanup",
      targetType: "StagingQaFixtures",
      targetId: null,
      metadata: {
        deleted: { ...deleted },
        retained: { ...retained },
      },
    },
  });
  return summary;
}
