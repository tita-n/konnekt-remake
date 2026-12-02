import "server-only";
import type { University } from "@prisma/client";
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";

/**
 * Public university directory. The finder only ever lists ACTIVE universities;
 * waitlisted and switched-off spaces are not discoverable by students.
 */
export interface PublicUniversity {
  id: string;
  name: string;
  shortName: string;
  slug: string;
  logoUrl: string | null;
  accentColor: string;
  status: "ACTIVE" | "WAITLIST" | "OFF";
  /** Coarse bucket only; absent when fewer than 10 reviews exist in 30 days. */
  reviewTimeHint: string | null;
  labels: LayerLabels;
  idCardEnabled: boolean;
  vouchingEnabled: boolean;
  studentEmailDomains: string[];
  matricPattern: string;
  policyVersion: string;
}

export interface LayerLabels {
  college: string;
  faculty: string;
  department: string;
}

export const DEFAULT_LABELS: LayerLabels = {
  college: "College",
  faculty: "Faculty",
  department: "Department",
};

export function parseLabels(value: unknown): LayerLabels {
  const raw = (value ?? {}) as Record<string, unknown>;
  const pick = (key: keyof LayerLabels) =>
    typeof raw[key] === "string" && (raw[key] as string).trim() ? (raw[key] as string).trim() : DEFAULT_LABELS[key];
  return { college: pick("college"), faculty: pick("faculty"), department: pick("department") };
}

export function parseFeatureFlags(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean")
      .slice(0, 20),
  );
}

export type ReviewTimeHint = "within a few hours" | "within a day" | "within 2 to 3 days";

/** Minimum sample before a university gets a public review-time hint. */
export const REVIEW_HINT_MIN_SAMPLE = 10;

export function reviewTimeHint(durationsMs: readonly number[]): ReviewTimeHint | null {
  if (durationsMs.length < REVIEW_HINT_MIN_SAMPLE) return null;
  const sorted = [...durationsMs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (median <= 6 * 60 * 60 * 1000) return "within a few hours";
  if (median <= 24 * 60 * 60 * 1000) return "within a day";
  return "within 2 to 3 days";
}

function toPublic(university: University, hint: ReviewTimeHint | null = null): PublicUniversity {
  return {
    id: university.id,
    name: university.name,
    shortName: university.shortName,
    slug: university.slug,
    logoUrl: university.logoUrl,
    accentColor: university.accentColor,
    status: university.status,
    reviewTimeHint: hint,
    labels: parseLabels(university.labels),
    idCardEnabled: university.idCardEnabled,
    vouchingEnabled: university.vouchingEnabled,
    studentEmailDomains: university.studentEmailDomains,
    matricPattern: university.matricPattern,
    policyVersion: university.policyVersion,
  };
}

export async function listActiveUniversities(): Promise<PublicUniversity[]> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [rows, decisions] = await Promise.all([
    platformDb.university.findMany({
    where: { status: "ACTIVE" },
    orderBy: { name: "asc" },
    take: 500,
    select: {
      id: true,
      name: true,
      shortName: true,
      slug: true,
      logoUrl: true,
      accentColor: true,
      status: true,
      labels: true,
      featureFlags: true,
      studentEmailDomains: true,
      idCardEnabled: true,
      vouchingEnabled: true,
      matricPattern: true,
      policyVersion: true,
      createdAt: true,
      updatedAt: true,
    },
    }),
    platformDb.verificationRequest.findMany({
      where: { status: { in: ["APPROVED", "REJECTED"] }, decidedAt: { gte: since } },
      select: { universityId: true, createdAt: true, decidedAt: true },
      take: 20_000,
    }),
  ]);
  const durations = new Map<string, number[]>();
  for (const decision of decisions) {
    if (!decision.decidedAt) continue;
    const list = durations.get(decision.universityId) ?? [];
    list.push(Math.max(0, decision.decidedAt.getTime() - decision.createdAt.getTime()));
    durations.set(decision.universityId, list);
  }
  return rows.map((row) => toPublic(row as University, reviewTimeHint(durations.get(row.id) ?? [])));
}

export async function findActiveUniversityBySlug(slug: string): Promise<PublicUniversity | null> {
  const row = await platformDb.university.findFirst({
    where: { slug, status: "ACTIVE" },
  });
  return row ? toPublic(row) : null;
}

/** Login branding only: never exposes more than the public directory fields. */
export async function findUniversityBrandingBySlug(slug: string): Promise<PublicUniversity | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const row = await platformDb.university.findFirst({ where: { slug } });
  return row ? toPublic(row) : null;
}

/** University record for a signed-in tenant, read through the tenant client. */
export async function getTenantUniversity(universityId: string) {
  const db = tenantDb(universityId);
  // University is platform-owned; tenant code reads it via this explicit
  // directory accessor rather than the tenant client.
  const row = await platformDb.university.findUnique({ where: { id: universityId } });
  if (!row) throw new Error("University not found");
  return { ...row, labels: parseLabels(row.labels), featureFlags: parseFeatureFlags(row.featureFlags) };
}

export { toPublic };
