import "server-only";
import { platformDb } from "@/lib/db/platform";
import { writeAudit } from "@/lib/audit";
import {
  FEATURE_KEYS,
  normaliseBanner,
  normaliseCap,
  parseFeatureFlags,
  resolveWriteBlock,
  signupCapReached,
  type BannerSeverity,
  type BrakeFlags,
  type FeatureKey,
  type WriteKind,
} from "@/lib/domain/brakes";
import { dailySignupCapReached } from "@/lib/domain/email-budget";

/**
 * Server-side brake enforcement. Platform/admin changes invalidate a short
 * cache so a flipped switch takes effect within seconds on every instance.
 */
const CACHE_MS = 5_000;

let cache: { at: number; value: PlatformState } | null = null;

export interface PlatformState {
  readOnly: boolean;
  features: Partial<Record<FeatureKey, boolean>>;
  bannerMessage: string | null;
  bannerSeverity: BannerSeverity;
  updatedAt: Date | null;
}

export class WriteBlockedError extends Error {
  readonly code: "read_only" | "feature_off";
  constructor(code: "read_only" | "feature_off", message: string) {
    super(message);
    this.name = "WriteBlockedError";
    this.code = code;
  }
}

function defaults(): PlatformState {
  return { readOnly: false, features: {}, bannerMessage: null, bannerSeverity: "INFO", updatedAt: null };
}

export async function getPlatformState(): Promise<PlatformState> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const row = await platformDb.platformControl.findUnique({ where: { id: "global" } });
  const value: PlatformState = row
    ? {
        readOnly: row.readOnly,
        features: parseFeatureFlags(row.features),
        bannerMessage: row.bannerMessage,
        bannerSeverity: (row.bannerSeverity as BannerSeverity) ?? "INFO",
        updatedAt: row.updatedAt,
      }
    : defaults();
  cache = { at: Date.now(), value };
  return value;
}

export function invalidateBrakeCache(): void {
  cache = null;
}

export async function getBrakeFlags(universityId?: string): Promise<BrakeFlags> {
  const platform = await getPlatformState();
  let university: Partial<Record<FeatureKey, boolean>> | undefined;
  if (universityId) {
    const row = await platformDb.university.findUnique({
      where: { id: universityId },
      select: { featureFlags: true },
    });
    university = parseFeatureFlags(row?.featureFlags);
  }
  return { readOnly: platform.readOnly, global: platform.features, university };
}

/** Throws a friendly, typed error when a write must be refused. */
export async function assertWrite(kind: WriteKind, universityId?: string): Promise<void> {
  const block = resolveWriteBlock(kind, await getBrakeFlags(universityId));
  if (block) throw new WriteBlockedError(block.code, block.message);
}

export interface SignupCapacity {
  verifiedOrPending: number;
  cap: number;
  reached: boolean;
  /** Accounts created since 00:00 UTC, and today's smaller wave cap. */
  dailySignups: number;
  dailyCap: number;
  dailyReached: boolean;
}

export async function getSignupCapacity(universityId: string): Promise<SignupCapacity> {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const [university, verifiedOrPending, dailySignups] = await Promise.all([
    platformDb.university.findUnique({
      where: { id: universityId },
      select: { signupCap: true, dailySignupCap: true },
    }),
    platformDb.user.count({
      where: { universityId, status: { in: ["VERIFIED", "PENDING"] } },
    }),
    platformDb.user.count({ where: { universityId, createdAt: { gte: startOfDay } } }),
  ]);
  const cap = university?.signupCap ?? 500;
  const dailyCap = university?.dailySignupCap ?? 40;
  return {
    verifiedOrPending,
    cap,
    reached: signupCapReached(verifiedOrPending, cap),
    dailySignups,
    dailyCap,
    dailyReached: dailySignupCapReached(dailySignups, dailyCap),
  };
}

/** Adds the address to the existing student waitlist. Idempotent per email. */
export async function joinCapacityWaitlist(email: string, reason = "signup_cap"): Promise<void> {
  const existing = await platformDb.waitlistEntry.findFirst({
    where: { kind: "STUDENT", email },
    select: { id: true },
  });
  if (existing) return;
  await platformDb.waitlistEntry.create({ data: { kind: "STUDENT", email } });
  await writeAudit({
    actorId: null,
    universityId: null,
    action: "waitlist.joined",
    targetType: "WaitlistEntry",
    metadata: { kind: "STUDENT", reason },
  }).catch(() => undefined);
}

export async function setPlatformControls(input: {
  actorId: string;
  readOnly: boolean;
  features: Partial<Record<FeatureKey, boolean>>;
  bannerMessage: string | null;
  bannerSeverity: string;
  reason: string;
}): Promise<void> {
  if (input.reason.trim().length < 3) throw new Error("Add a reason for the audit log.");
  const features = Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, input.features[key] !== false]),
  );
  const banner = normaliseBanner({ message: input.bannerMessage, severity: input.bannerSeverity });
  await platformDb.platformControl.upsert({
    where: { id: "global" },
    create: {
      id: "global",
      readOnly: input.readOnly,
      features,
      bannerMessage: banner.message,
      bannerSeverity: banner.severity,
      updatedById: input.actorId,
    },
    update: {
      readOnly: input.readOnly,
      features,
      bannerMessage: banner.message,
      bannerSeverity: banner.severity,
      updatedById: input.actorId,
    },
  });
  invalidateBrakeCache();
  await writeAudit({
    actorId: input.actorId,
    universityId: null,
    action: "platform.controls",
    targetType: "PlatformControl",
    targetId: "global",
    metadata: {
      reason: input.reason.trim().slice(0, 300),
      readOnly: input.readOnly,
      disabled: FEATURE_KEYS.filter((key) => features[key] === false),
      bannerSeverity: banner.severity,
      bannerSet: Boolean(banner.message),
    },
  });
}

export async function setUniversityControls(input: {
  actorId: string;
  universityId: string;
  features: Partial<Record<FeatureKey, boolean>>;
  signupCap: unknown;
  dailySignupCap: unknown;
  reason: string;
}): Promise<void> {
  if (input.reason.trim().length < 3) throw new Error("Add a reason for the audit log.");
  const cap = normaliseCap(input.signupCap);
  if (cap === null) throw new Error("The signup cap must be a whole number between 1 and 100,000.");
  const dailyCap = normaliseCap(input.dailySignupCap);
  if (dailyCap === null) throw new Error("The daily signup cap must be a whole number between 1 and 100,000.");
  const current = await platformDb.university.findUnique({
    where: { id: input.universityId },
    select: { featureFlags: true },
  });
  if (!current) throw new Error("University not found.");
  const existing = parseFeatureFlags(current.featureFlags);
  const features = Object.fromEntries(
    FEATURE_KEYS.map((key) => [key, input.features[key] !== false]),
  );
  await platformDb.university.update({
    where: { id: input.universityId },
    data: { signupCap: cap, dailySignupCap: dailyCap, featureFlags: { ...existing, ...features } },
  });
  invalidateBrakeCache();
  await writeAudit({
    actorId: input.actorId,
    universityId: input.universityId,
    action: "university.brakes",
    targetType: "University",
    targetId: input.universityId,
    metadata: {
      reason: input.reason.trim().slice(0, 300),
      signupCap: cap,
      dailySignupCap: dailyCap,
      disabled: FEATURE_KEYS.filter((key) => features[key] === false),
    },
  });
}

export async function getBanner(): Promise<{ message: string; severity: BannerSeverity } | null> {
  const state = await getPlatformState();
  if (!state.bannerMessage) return null;
  return { message: state.bannerMessage, severity: state.bannerSeverity };
}
