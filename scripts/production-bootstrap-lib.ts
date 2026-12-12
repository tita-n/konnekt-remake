import { createHash, randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import type { PrismaClient } from "@prisma/client";
import { isValidHexColor } from "../src/lib/production-profile";

/**
 * Production bootstrap: one real university, its academic tree from a CSV, and
 * invitations for the first university admin and the first platform admin.
 *
 * It is deliberately separate from the demo seed. Nothing here creates demo
 * users, a shared password or example content. Every write is idempotent by
 * slug/email/path, and the run records one audit entry. No password is ever
 * returned, logged or emailed: each invitee starts with an unusable random hash
 * and receives a single-use password-set link.
 */

const RESET_TTL_MINUTES = 30;

export interface UniversityConfig {
  name: string;
  shortName: string;
  slug: string;
  accentColor: string;
  timezone: string;
  studentEmailDomains: string[];
  matricPattern: string;
  labels?: Record<string, string>;
  idCardEnabled?: boolean;
  vouchingEnabled?: boolean;
  status?: "ACTIVE" | "WAITLIST" | "OFF";
}

export interface AcademicRow {
  type: "COLLEGE" | "FACULTY" | "DEPARTMENT";
  name: string;
  parent: string | null;
  levels: number[];
}

export interface ProductionBootstrapInput {
  university: UniversityConfig;
  academicCsv: string;
  universityAdminEmail: string;
  platformAdminEmail: string;
  appUrl: string;
  sendInvite: (input: { to: string; role: "UNIVERSITY_ADMIN" | "PLATFORM_ADMIN"; universityName: string; resetUrl: string }) => Promise<void>;
  now?: Date;
}

export interface ProductionBootstrapResult {
  universityId: string;
  universityCreated: boolean;
  academicNodesCreated: number;
  universityAdminCreated: boolean;
  platformAdminCreated: boolean;
  invitesSent: number;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TYPES = new Set(["COLLEGE", "FACULTY", "DEPARTMENT"]);
const SYSTEM_DEMO_MARKERS = ["ALLOW_DEMO_SEED", "SEED_DEMO", "DEMO_SEED"];

function fail(message: string): never {
  throw new Error(message);
}

/** Refuse anything that is not an explicitly production-targeted run. */
export function assertProductionBootstrapEnvironment(env: Record<string, string | undefined>): void {
  if (env.DEPLOY_ENVIRONMENT !== "production") {
    fail("Refusing production bootstrap: DEPLOY_ENVIRONMENT must be exactly 'production'.");
  }
  if (env.NODE_ENV !== "production") {
    fail("Refusing production bootstrap: NODE_ENV must be 'production'.");
  }
  for (const marker of ["VERCEL_ENV", "APP_ENV", "KONNEKT_ENV"]) {
    const value = env[marker]?.trim().toLowerCase();
    if (value && value !== "production" && value !== "prod") {
      fail(`Refusing production bootstrap: ${marker} says '${value}', not production.`);
    }
  }
  for (const marker of SYSTEM_DEMO_MARKERS) {
    if (env[marker] === "1") fail(`Refusing production bootstrap: demo seeding (${marker}) is forbidden.`);
  }
  for (const name of [
    "APP_URL",
    "DATABASE_URL",
    "RESEND_API_KEY",
    "EMAIL_FROM",
    "PRODUCTION_UNIVERSITY_JSON",
    "PRODUCTION_ACADEMIC_CSV",
    "PRODUCTION_UNIVERSITY_ADMIN_EMAIL",
    "PRODUCTION_PLATFORM_ADMIN_EMAIL",
  ]) {
    if (!env[name]?.trim()) fail(`Refusing production bootstrap: ${name} is required.`);
  }
  if (!/^https:\/\//i.test(env.APP_URL!.trim())) {
    fail("Refusing production bootstrap: APP_URL must be an https:// URL.");
  }
  for (const name of ["PRODUCTION_UNIVERSITY_ADMIN_EMAIL", "PRODUCTION_PLATFORM_ADMIN_EMAIL"]) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env[name]!.trim())) {
      fail(`Refusing production bootstrap: ${name} must be an email address.`);
    }
  }
}

export function parseUniversityConfig(raw: string): UniversityConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail("University config is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") fail("University config must be a JSON object.");
  const value = parsed as Record<string, unknown>;
  const string = (key: string) => {
    const candidate = value[key];
    if (typeof candidate !== "string" || !candidate.trim()) fail(`University config.${key} is required.`);
    return candidate.trim();
  };
  const name = string("name");
  const shortName = string("shortName");
  const slug = string("slug");
  if (!SLUG.test(slug)) fail("University config.slug must be lowercase letters, numbers and single hyphens.");
  const accentColor = string("accentColor");
  if (!isValidHexColor(accentColor)) fail("University config.accentColor must be a #RRGGBB colour.");
  const timezone = string("timezone");
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    fail("University config.timezone must be a valid IANA timezone.");
  }
  const domains = value.studentEmailDomains;
  if (!Array.isArray(domains) || domains.length === 0) fail("University config.studentEmailDomains must be a non-empty array.");
  const studentEmailDomains = domains.map((domain) => {
    if (typeof domain !== "string" || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain.trim())) {
      fail("University config.studentEmailDomains contains an invalid domain.");
    }
    return domain.trim().toLowerCase();
  });
  const matricPattern = string("matricPattern");
  try {
    new RegExp(matricPattern);
  } catch {
    fail("University config.matricPattern must be a valid regular expression.");
  }
  const labels =
    value.labels && typeof value.labels === "object" && !Array.isArray(value.labels)
      ? Object.fromEntries(
          Object.entries(value.labels as Record<string, unknown>).map(([key, label]) => {
            if (typeof label !== "string" || !label.trim()) fail(`University config.labels.${key} must be a string.`);
            return [key.toLowerCase(), label.trim()];
          }),
        )
      : undefined;
  const status = value.status;
  if (status !== undefined && !["ACTIVE", "WAITLIST", "OFF"].includes(String(status))) {
    fail("University config.status must be ACTIVE, WAITLIST or OFF.");
  }
  return {
    name,
    shortName,
    slug,
    accentColor,
    timezone,
    studentEmailDomains: [...new Set(studentEmailDomains)],
    matricPattern,
    labels,
    idCardEnabled: value.idCardEnabled !== false,
    vouchingEnabled: value.vouchingEnabled === true,
    status: (status as UniversityConfig["status"]) ?? "ACTIVE",
  };
}

/**
 * CSV columns: type,name,parent,levels
 * - type: COLLEGE, FACULTY or DEPARTMENT
 * - parent: the exact name of the parent row, or empty for a root
 * - levels: pipe-separated levels for a department, e.g. 100|200|300
 * A header row is optional. Comments start with #.
 */
export function parseAcademicCsv(csv: string): AcademicRow[] {
  const rows: AcademicRow[] = [];
  const lines = csv.split(/\r?\n/);
  let first = true;
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (first && /^type\s*,\s*name\s*,\s*parent/i.test(line)) {
      first = false;
      continue;
    }
    first = false;
    const cells = line.split(",").map((cell) => cell.trim());
    if (cells.length < 2) fail(`Academic CSV line ${index + 1} needs at least type and name.`);
    const type = cells[0]?.toUpperCase() ?? "";
    if (!TYPES.has(type)) fail(`Academic CSV line ${index + 1} has an unknown type.`);
    const name = cells[1];
    if (!name) fail(`Academic CSV line ${index + 1} is missing a name.`);
    const parentCell = cells[2];
    const parent = parentCell && !["-", "root", "none"].includes(parentCell.toLowerCase()) ? parentCell : null;
    const levels = (cells[3] ?? "")
      .split(/[|;]/)
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => {
        const level = Number(value);
        if (!Number.isInteger(level) || level < 100 || level > 900) {
          fail(`Academic CSV line ${index + 1} has an invalid level.`);
        }
        return level;
      });
    if (type !== "DEPARTMENT" && levels.length > 0) {
      fail(`Academic CSV line ${index + 1}: only departments may list levels.`);
    }
    rows.push({ type: type as AcademicRow["type"], name, parent, levels: [...new Set(levels)] });
  }
  if (rows.length === 0) fail("Academic CSV contains no rows.");
  const names = new Set<string>();
  for (const row of rows) {
    const key = row.name.toLowerCase();
    if (names.has(key)) fail(`Academic CSV contains the duplicate name '${row.name}'.`);
    names.add(key);
  }
  for (const row of rows) {
    if (row.parent && !names.has(row.parent.toLowerCase())) {
      fail(`Academic CSV row '${row.name}' names an unknown parent '${row.parent}'.`);
    }
    if (row.parent && row.parent.toLowerCase() === row.name.toLowerCase()) {
      fail(`Academic CSV row '${row.name}' cannot be its own parent.`);
    }
  }
  return rows;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function availableUsername(db: PrismaClient, email: string): Promise<string> {
  const local = email.split("@")[0]?.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 20) || "admin";
  const base = local.length >= 3 ? local : `admin_${local}`;
  for (let suffix = 0; suffix < 100; suffix += 1) {
    const candidate = suffix === 0 ? base : `${base}_${suffix + 1}`;
    const taken = await db.user.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  fail("Could not allocate a unique username.");
}

async function unusablePasswordHash(): Promise<string> {
  return hash(randomBytes(48).toString("base64url"), {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });
}

async function ensureUniversity(db: PrismaClient, config: UniversityConfig) {
  const existing = await db.university.findUnique({ where: { slug: config.slug } });
  if (existing) {
    const university = await db.university.update({
      where: { id: existing.id },
      data: {
        name: config.name,
        shortName: config.shortName,
        accentColor: config.accentColor,
        timezone: config.timezone,
        studentEmailDomains: config.studentEmailDomains,
        matricPattern: config.matricPattern,
        idCardEnabled: config.idCardEnabled ?? true,
        vouchingEnabled: config.vouchingEnabled ?? false,
        status: config.status ?? "ACTIVE",
        ...(config.labels ? { labels: config.labels } : {}),
      },
    });
    return { university, created: false };
  }
  const university = await db.university.create({
    data: {
      name: config.name,
      shortName: config.shortName,
      slug: config.slug,
      accentColor: config.accentColor,
      timezone: config.timezone,
      studentEmailDomains: config.studentEmailDomains,
      matricPattern: config.matricPattern,
      idCardEnabled: config.idCardEnabled ?? true,
      vouchingEnabled: config.vouchingEnabled ?? false,
      status: config.status ?? "ACTIVE",
      labels: config.labels ?? { college: "College", faculty: "Faculty", department: "Department" },
      // No demo capabilities. Campus Voice and similar features stay off.
      featureFlags: { campusVoice: false },
    },
  });
  return { university, created: true };
}

interface NodeRecord {
  id: string;
  path: string;
  parentPath: string;
}

async function ensureAcademicTree(db: PrismaClient, universityId: string, rows: AcademicRow[]): Promise<number> {
  const byName = new Map<string, NodeRecord>();
  const pending = [...rows];
  let created = 0;
  let guard = 0;
  while (pending.length) {
    if (guard++ > rows.length + 5) fail("Academic CSV has a parent cycle.");
    let progressed = false;
    for (let index = 0; index < pending.length; index += 1) {
      const row = pending[index];
      if (!row) continue;
      const parent = row.parent ? byName.get(row.parent.toLowerCase()) : null;
      if (row.parent && !parent) continue;
      const parentId = parent?.id ?? null;
      const parentPath = parent?.parentPath ?? "";
      const slug = slugify(row.name);
      const existing = await db.academicNode.findFirst({
        where: { universityId, parentPath, slug },
        select: { id: true, path: true, parentPath: true },
      });
      const record =
        existing ??
        (await db.academicNode.create({
          data: {
            universityId,
            parentId,
            type: row.type,
            name: row.name,
            slug,
            path: parentPath,
            parentPath,
            sortOrder: [...byName.values()].filter((node) => node.parentPath === parentPath).length,
            levels: row.levels,
          },
          select: { id: true, path: true, parentPath: true },
        }));
      if (!existing) created += 1;
      byName.set(row.name.toLowerCase(), record);
      pending.splice(index, 1);
      index -= 1;
      progressed = true;
    }
    if (!progressed) fail("Academic CSV has rows whose parents could not be resolved.");
  }
  return created;
}

async function ensureInvitedAdmin(
  db: PrismaClient,
  input: {
    email: string;
    fullName: string;
    universityId: string | null;
    role: "UNIVERSITY_ADMIN" | "PLATFORM_ADMIN";
    appUrl: string;
    universityName: string;
    now: Date;
    sendInvite: ProductionBootstrapInput["sendInvite"];
  },
): Promise<{ created: boolean; inviteSent: boolean; userId: string }> {
  const email = input.email.trim().toLowerCase();
  const policyVersion =
    input.universityId
      ? (await db.university.findUnique({ where: { id: input.universityId }, select: { policyVersion: true } }))?.policyVersion
      : undefined;
  let user = await db.user.findUnique({ where: { email } });
  let created = false;
  if (!user) {
    if (!input.universityId) fail("A platform admin needs a home university; run the university step first.");
    user = await db.user.create({
      data: {
        universityId: input.universityId,
        email,
        emailVerified: true,
        username: await availableUsername(db, email),
        passwordHash: await unusablePasswordHash(),
        fullName: input.fullName,
        status: "VERIFIED",
        onboardingCompletedAt: input.now,
        consentAcceptedAt: input.now,
        consentPolicyVersion: policyVersion ?? "2026-01-01",
      },
    });
    created = true;
  }

  const existingRole = await db.roleAssignment.findFirst({
    where: { userId: user.id, role: input.role, universityId: input.universityId },
    select: { id: true },
  });
  if (!existingRole) {
    await db.roleAssignment.create({
      data: { userId: user.id, universityId: input.universityId, role: input.role },
    });
  }

  const completedReset = await db.passwordResetToken.findFirst({
    where: { userId: user.id, usedAt: { not: null } },
    select: { id: true },
  });
  const activeReset = await db.passwordResetToken.findFirst({
    where: { userId: user.id, usedAt: null, expiresAt: { gt: input.now } },
    select: { id: true },
  });
  if (completedReset || activeReset) return { created, inviteSent: false, userId: user.id };

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await db.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(input.now.getTime() + RESET_TTL_MINUTES * 60 * 1000) },
  });
  try {
    await input.sendInvite({
      to: email,
      role: input.role,
      universityName: input.universityName,
      resetUrl: `${input.appUrl.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}`,
    });
  } catch (error) {
    await db.passwordResetToken.deleteMany({ where: { tokenHash } });
    throw error;
  }
  return { created, inviteSent: true, userId: user.id };
}

export async function bootstrapProduction(
  db: PrismaClient,
  input: ProductionBootstrapInput,
): Promise<ProductionBootstrapResult> {
  const now = input.now ?? new Date();
  const rows = parseAcademicCsv(input.academicCsv);
  const { university, created: universityCreated } = await ensureUniversity(db, input.university);
  const academicNodesCreated = await ensureAcademicTree(db, university.id, rows);

  const universityAdmin = await ensureInvitedAdmin(db, {
    email: input.universityAdminEmail,
    fullName: "University Administrator",
    universityId: university.id,
    role: "UNIVERSITY_ADMIN",
    appUrl: input.appUrl,
    universityName: university.name,
    now,
    sendInvite: input.sendInvite,
  });
  const platformAdmin = await ensureInvitedAdmin(db, {
    email: input.platformAdminEmail,
    fullName: "Platform Administrator",
    universityId: university.id,
    role: "PLATFORM_ADMIN",
    appUrl: input.appUrl,
    universityName: university.name,
    now,
    sendInvite: input.sendInvite,
  });

  await db.auditLog.create({
    data: {
      actorId: platformAdmin.userId,
      universityId: university.id,
      action: "production.bootstrap",
      targetType: "University",
      targetId: university.id,
      metadata: {
        universityCreated,
        academicNodesCreated,
        universityAdminCreated: universityAdmin.created,
        platformAdminCreated: platformAdmin.created,
        invitesSent: Number(universityAdmin.inviteSent) + Number(platformAdmin.inviteSent),
        // Record the guard outcome, never a credential.
        demoSeedRefused: true,
      },
    },
  });

  return {
    universityId: university.id,
    universityCreated,
    academicNodesCreated,
    universityAdminCreated: universityAdmin.created,
    platformAdminCreated: platformAdmin.created,
    invitesSent: Number(universityAdmin.inviteSent) + Number(platformAdmin.inviteSent),
  };
}

