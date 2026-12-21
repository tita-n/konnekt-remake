"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { UniversityStatus } from "@prisma/client";
import { requirePlatformAdmin, requireStepUp } from "@/lib/auth/guards";
import {
  createUniversity,
  inviteUniversityAdmin,
  setUniversityStatus,
  updateUniversityFeatures,
} from "@/lib/services/platform";
import { emailSchema, slugSchema, universityNameSchema } from "@/lib/validation/schemas";
import { checkAccentContrast, hexColourSchema } from "@/lib/domain/color";
import { writeAudit } from "@/lib/audit";
import {
  grantPlatformUserRole,
  revokePlatformUserRole,
  setPlatformUserStatus,
} from "@/lib/services/platform-users";
import type { Role } from "@prisma/client";
import type { FormState } from "@/lib/action-state";
import { FEATURE_KEYS, type FeatureKey } from "@/lib/domain/brakes";
import { setPlatformControls, setUniversityControls } from "@/lib/services/brakes";

const createSchema = z.object({
  name: universityNameSchema,
  shortName: z.string().trim().min(2, "Short name is required.").max(24),
  slug: slugSchema,
  accentColor: hexColourSchema,
  matricPattern: z.string().trim().min(1, "Enter the matric format.").max(200),
  idCardEnabled: z.boolean(),
  vouchingEnabled: z.boolean(),
  studentEmailDomains: z.array(z.string().trim().min(3).max(120)).max(10),
  firstAdminEmail: z.string().trim().optional(),
});

export async function createUniversityAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const domains = String(formData.get("studentEmailDomains") ?? "")
    .split(/[\s,;]+/)
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
  const parsed = createSchema.safeParse({
    name: formData.get("name"),
    shortName: formData.get("shortName"),
    slug: formData.get("slug"),
    accentColor: formData.get("accentColor"),
    matricPattern: formData.get("matricPattern"),
    idCardEnabled: formData.get("idCardEnabled") === "on",
    vouchingEnabled: formData.get("vouchingEnabled") === "on",
    studentEmailDomains: domains,
    firstAdminEmail: (formData.get("firstAdminEmail") as string | null) ?? undefined,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form.", field: String(issue?.path[0] ?? "") };
  }
  const firstAdminEmail = parsed.data.firstAdminEmail?.trim() || undefined;
  if (firstAdminEmail) {
    const emailCheck = emailSchema.safeParse(firstAdminEmail);
    if (!emailCheck.success) return { error: "Enter a valid email for the first admin.", field: "firstAdminEmail" };
  }
  const contrast = checkAccentContrast(parsed.data.accentColor);
  if (!contrast.passes) return { error: contrast.messages[0] ?? "That accent is not accessible." };
  try {
    new RegExp(parsed.data.matricPattern);
  } catch {
    return { error: "The matric pattern is not a valid regular expression.", field: "matricPattern" };
  }

  const result = await createUniversity({
    actorId: admin.id,
    ...parsed.data,
    firstAdminEmail,
    labels: { college: "College", faculty: "Faculty", department: "Department" },
  });
  if (!result.ok) return { error: result.error };
  revalidatePath("/platform");
  revalidatePath("/platform/universities");
  return { ok: true, message: "University created and switched on." };
}

export async function setStatusAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/universities");
  const universityId = String(formData.get("universityId") ?? "");
  const status = String(formData.get("status") ?? "") as UniversityStatus;
  if (!["WAITLIST", "ACTIVE", "OFF"].includes(status)) return { error: "Unknown status." };
  const result = await setUniversityStatus({ actorId: admin.id, universityId, status });
  if (!result.ok) return { error: result.error };
  revalidatePath("/platform");
  revalidatePath("/platform/universities");
  revalidatePath(`/platform/universities/${universityId}`);
  return {
    ok: true,
    message: status === "ACTIVE" ? "University is live." : status === "OFF" ? "University switched off." : "Moved to the waitlist.",
  };
}

export async function updateFeaturesAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/universities");
  const universityId = String(formData.get("universityId") ?? "");
  const known = ["feed", "communities", "events", "messaging", "campusVoice", "marketplace"] as const;
  const featureFlags = Object.fromEntries(known.map((flag) => [flag, formData.get(flag) === "on"]));
  const rawWait = Number(formData.get("newAccountWaitHours") ?? 24);
  if (!Number.isInteger(rawWait) || rawWait < 0 || rawWait > 72) {
    return { error: "Wait hours must be a whole number between 0 and 72." };
  }
  const result = await updateUniversityFeatures({
    actorId: admin.id,
    universityId,
    idCardEnabled: formData.get("idCardEnabled") === "on",
    vouchingEnabled: formData.get("vouchingEnabled") === "on",
    featureFlags,
    newAccountWaitHours: rawWait,
    exemptStaff: formData.get("exemptStaff") === "on",
  });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/platform/universities/${universityId}`);
  return { ok: true, message: "Capabilities updated." };
}

export async function inviteAdminAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const universityId = String(formData.get("universityId") ?? "");
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address.", field: "email" };
  const result = await inviteUniversityAdmin({
    actorId: admin.id,
    universityId,
    email: parsed.data,
    role: "UNIVERSITY_ADMIN",
  });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/platform/universities/${universityId}`);
  return { ok: true, message: "Invitation sent." };
}

export async function cancelPlatformInviteAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const inviteId = String(formData.get("inviteId") ?? "");
  const { platformDb } = await import("@/lib/db/platform");
  const result = await platformDb.roleInvite.deleteMany({ where: { id: inviteId, acceptedAt: null } });
  if (result.count !== 1) return { error: "Invitation not found." };
  await writeAudit({
    actorId: admin.id,
    universityId: String(formData.get("universityId") ?? "") || null,
    action: "platform.invite_cancelled",
    targetType: "RoleInvite",
    targetId: inviteId,
  });
  revalidatePath(`/platform/universities/${formData.get("universityId") ?? ""}`);
  return { ok: true, message: "Invitation cancelled." };
}

/* ------------------------------ Platform users ---------------------------- */

const userStatusSchema = z.object({
  userId: z.string().min(1),
  target: z.enum(["SUSPENDED", "VERIFIED"]),
  reason: z.string().trim().min(3, "Add a reason for the audit log.").max(300),
  until: z.string().trim().max(40).optional(),
});

export async function platformUserStatusAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/users");
  const parsed = userStatusSchema.safeParse({
    userId: formData.get("userId"),
    target: formData.get("target"),
    reason: formData.get("reason"),
    until: formData.get("until") || undefined,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form.", field: String(issue?.path[0] ?? "") };
  }
  const result = await setPlatformUserStatus({ actorId: admin.id, ...parsed.data });
  if (!result.ok) return { error: result.error };
  revalidatePath("/platform/users");
  revalidatePath(`/platform/users/${parsed.data.userId}`);
  return { ok: true, message: parsed.data.target === "SUSPENDED" ? "Account suspended." : "Account reinstated." };
}

const roleGrantSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(["UNIVERSITY_ADMIN", "REVIEWER", "MODERATOR", "OFFICIAL"]),
  reason: z.string().trim().min(3, "Add a reason for the audit log.").max(300),
});

export async function platformGrantRoleAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/users");
  const parsed = roleGrantSchema.safeParse({
    userId: formData.get("userId"),
    role: formData.get("role"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form.", field: String(issue?.path[0] ?? "") };
  }
  const result = await grantPlatformUserRole({
    actorId: admin.id,
    userId: parsed.data.userId,
    role: parsed.data.role as Role,
    reason: parsed.data.reason,
  });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/platform/users/${parsed.data.userId}`);
  return { ok: true, message: "Role granted. Their sessions were revoked." };
}

const roleRevokeSchema = z.object({
  userId: z.string().min(1),
  assignmentId: z.string().min(1),
  reason: z.string().trim().min(3, "Add a reason for the audit log.").max(300),
});

export async function platformRevokeRoleAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/users");
  const parsed = roleRevokeSchema.safeParse({
    userId: formData.get("userId"),
    assignmentId: formData.get("assignmentId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form.", field: String(issue?.path[0] ?? "") };
  }
  const result = await revokePlatformUserRole({ actorId: admin.id, ...parsed.data });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/platform/users/${parsed.data.userId}`);
  return { ok: true, message: "Role removed. Their sessions were revoked." };
}

/* ------------------------------ Pilot brakes ------------------------------- */

const controlsSchema = z.object({
  readOnly: z.boolean(),
  bannerMessage: z.string().trim().max(280).optional().default(""),
  bannerSeverity: z.enum(["INFO", "WARNING", "CRITICAL"]),
  reason: z.string().trim().min(3, "Add a reason for the audit log.").max(300),
});

export async function setControlsAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/controls");
  const parsed = controlsSchema.safeParse({
    readOnly: formData.get("readOnly") === "on",
    bannerMessage: String(formData.get("bannerMessage") ?? ""),
    bannerSeverity: String(formData.get("bannerSeverity") ?? "INFO"),
    reason: String(formData.get("reason") ?? ""),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form.", field: String(issue?.path[0] ?? "") };
  }
  const features = Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, formData.get(`feature_${key}`) === "on"]),
  ) as Partial<Record<FeatureKey, boolean>>;
  try {
    await setPlatformControls({
      actorId: admin.id,
      readOnly: parsed.data.readOnly,
      features,
      bannerMessage: parsed.data.bannerMessage || null,
      bannerSeverity: parsed.data.bannerSeverity,
      reason: parsed.data.reason,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the controls." };
  }
  revalidatePath("/");
  revalidatePath("/platform/controls");
  revalidatePath("/platform");
  return { ok: true, message: parsed.data.readOnly ? "Read-only mode is on." : "Controls saved." };
}

const universityBrakesSchema = z.object({
  universityId: z.string().min(1),
  signupCap: z.coerce.number().int().min(1).max(100_000),
  dailySignupCap: z.coerce.number().int().min(1).max(100_000),
  reason: z.string().trim().min(3, "Add a reason for the audit log.").max(300),
});

export async function setUniversityBrakesAction(prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  // Kill switches, suspension and role changes need a fresh second factor.
  await requireStepUp("/platform/universities");
  const parsed = universityBrakesSchema.safeParse({
    universityId: formData.get("universityId"),
    signupCap: formData.get("signupCap"),
    dailySignupCap: formData.get("dailySignupCap"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form.", field: String(issue?.path[0] ?? "") };
  }
  const features = Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, formData.get(`feature_${key}`) === "on"]),
  ) as Partial<Record<FeatureKey, boolean>>;
  try {
    await setUniversityControls({ actorId: admin.id, ...parsed.data, features });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the brakes." };
  }
  revalidatePath(`/platform/universities/${parsed.data.universityId}`);
  revalidatePath("/platform/universities");
  revalidatePath("/admin");
  return { ok: true, message: "Signup caps and switches saved." };
}
