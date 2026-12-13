import "server-only";
import { platformDb } from "@/lib/db/platform";
import { writeAudit } from "@/lib/audit";

import { SUPPORT_CATEGORIES, type SupportCategory, type SupportStatus } from "@/lib/domain/support";
export type { SupportCategory, SupportStatus };

const MAX_DESCRIPTION = 4000;

export function parseSupportInput(input: {
  email: unknown;
  category: unknown;
  description: unknown;
}): { ok: true; email: string; category: SupportCategory; description: string } | { ok: false; error: string } {
  const email = typeof input.email === "string" ? input.email.trim().slice(0, 254) : "";
  const category = typeof input.category === "string" ? input.category : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid email address." };
  if (!(SUPPORT_CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false, error: "Choose what this is about." };
  }
  if (description.length < 10) return { ok: false, error: "Add a little more detail (at least 10 characters)." };
  if (description.length > MAX_DESCRIPTION) return { ok: false, error: "That is too long. Keep it under 4000 characters." };
  return { ok: true, email, category: category as SupportCategory, description };
}

export async function createSupportCase(input: {
  userId?: string | null;
  universityId?: string | null;
  email: string;
  category: SupportCategory;
  description: string;
}) {
  const created = await platformDb.supportCase.create({
    data: {
      userId: input.userId ?? null,
      universityId: input.universityId ?? null,
      email: input.email,
      category: input.category,
      description: input.description,
    },
    select: { id: true, createdAt: true },
  });
  await writeAudit({
    actorId: input.userId ?? null,
    universityId: input.universityId ?? null,
    action: "support.opened",
    targetType: "SupportCase",
    targetId: created.id,
    metadata: { category: input.category },
  });
  return created;
}

export async function listSupportCases(filter: { universityId?: string; status?: SupportStatus } = {}) {
  return platformDb.supportCase.findMany({
    where: {
      ...(filter.universityId ? { universityId: filter.universityId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      email: true,
      category: true,
      description: true,
      status: true,
      internalNotes: true,
      universityId: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

export async function updateSupportCase(input: {
  actorId: string;
  universityId: string | null;
  caseId: string;
  status: SupportStatus;
  notes?: string;
}) {
  const before = await platformDb.supportCase.findUnique({
    where: { id: input.caseId },
    select: { status: true },
  });
  if (!before) throw new Error("That support request no longer exists.");
  const updated = await platformDb.supportCase.update({
    where: { id: input.caseId },
    data: {
      status: input.status,
      ...(input.notes !== undefined ? { internalNotes: input.notes.slice(0, 4000) } : {}),
    },
    select: { id: true, status: true },
  });
  await writeAudit({
    actorId: input.actorId,
    universityId: input.universityId,
    action: "support.status",
    targetType: "SupportCase",
    targetId: input.caseId,
    metadata: { from: before.status, to: updated.status },
  });
  return updated;
}

export async function getSupportCaseUniversityId(caseId: string) {
  const row = await platformDb.supportCase.findUnique({
    where: { id: caseId },
    select: { universityId: true },
  });
  return row?.universityId ?? null;
}
