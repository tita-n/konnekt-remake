import "server-only";
import type { UserStatus, Visibility } from "@prisma/client";
import { tenantDb } from "@/lib/db/tenant";
import { listAcademicNodes } from "./academic";
import { lineageFor } from "./student-path";
import { parseMentions } from "@/lib/domain/posts";

export interface ProfileView {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  bio: string | null;
  /** Resolved @handles in the bio; unresolved names stay plain text. */
  mentions: string[];
  status: UserStatus;
  isPostgraduate: boolean;
  interests: string[];
  createdAt: Date;
  level: number | null;
  departmentName: string | null;
  facultyName: string | null;
  collegeName: string | null;
  departmentVisibility: Visibility;
  levelVisibility: Visibility;
  isOfficial: boolean;
}

const profileSelect = {
  id: true,
  username: true,
  fullName: true,
  photoUrl: true,
  bio: true,
  status: true,
  isPostgraduate: true,
  interests: true,
  createdAt: true,
  level: true,
  departmentNodeId: true,
  departmentVisibility: true,
  levelVisibility: true,
  roles: { select: { role: true } },
} as const;

type ProfileRow = {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  bio: string | null;
  status: UserStatus;
  isPostgraduate: boolean;
  interests: string[];
  createdAt: Date;
  level: number | null;
  departmentNodeId: string | null;
  departmentVisibility: Visibility;
  levelVisibility: Visibility;
  roles: Array<{ role: string }>;
};

function toView(row: ProfileRow, nodes: Awaited<ReturnType<typeof listAcademicNodes>>, mentions: string[] = []): ProfileView {
  const lineage = row.departmentNodeId ? lineageFor(nodes, row.departmentNodeId) : { college: null, faculty: null, department: null };
  return {
    mentions,
    id: row.id,
    username: row.username,
    fullName: row.fullName,
    photoUrl: row.photoUrl,
    bio: row.bio,
    status: row.status,
    isPostgraduate: row.isPostgraduate,
    interests: row.interests,
    createdAt: row.createdAt,
    level: row.level,
    departmentName: lineage.department?.name ?? null,
    facultyName: lineage.faculty?.name ?? null,
    collegeName: lineage.college?.name ?? null,
    departmentVisibility: row.departmentVisibility,
    levelVisibility: row.levelVisibility,
    isOfficial: row.roles.some((role) => role.role === "OFFICIAL"),
  };
}

export async function getStudentProfile(universityId: string, username: string): Promise<ProfileView | null> {
  const db = tenantDb(universityId);
  const row = await db.user.findFirst({
    where: { username: username.toLowerCase(), status: { in: ["VERIFIED", "ALUMNI"] } },
    select: profileSelect,
  });
  if (!row) return null;
  const [nodes, mentions] = await Promise.all([
    listAcademicNodes(universityId),
    resolvedBioMentions(db, row.id),
  ]);
  return toView(row, nodes, mentions);
}

export async function getOwnProfile(universityId: string, userId: string): Promise<ProfileView | null> {
  const db = tenantDb(universityId);
  const row = await db.user.findFirst({ where: { id: userId }, select: profileSelect });
  if (!row) return null;
  const [nodes, mentions] = await Promise.all([
    listAcademicNodes(universityId),
    resolvedBioMentions(db, row.id),
  ]);
  return toView(row, nodes, mentions);
}

/** Stored BIO mentions for a profile row, active and lowercased. */
async function resolvedBioMentions(db: ReturnType<typeof tenantDb>, userId: string): Promise<string[]> {
  const rows = await db.mention.findMany({
    where: { sourceType: "BIO", sourceId: userId },
    select: { mentionedUser: { select: { username: true, status: true } } },
  });
  return rows
    .filter((row) => row.mentionedUser.status === "VERIFIED" || row.mentionedUser.status === "ALUMNI")
    .map((row) => row.mentionedUser.username.toLowerCase());
}

/**
 * Re-resolve a bio on save. The same rules as posts: same university, active,
 * not blocked in either direction and never the author. Unresolved handles are
 * simply absent, so the renderer leaves them as text.
 */
export async function syncBioMentions(userId: string, universityId: string, bio: string | null): Promise<void> {
  const db = tenantDb(universityId);
  await db.mention.deleteMany({ where: { sourceType: "BIO", sourceId: userId } });
  const handles = bio ? parseMentions(bio) : [];
  if (handles.length === 0) return;
  const [users, blocks] = await Promise.all([
    db.user.findMany({
      where: {
        username: { in: handles },
        status: { in: ["VERIFIED", "ALUMNI"] },
        id: { not: userId },
      },
      select: { id: true },
      take: 20,
    }),
    db.block.findMany({
      where: {
        OR: [{ userId }, { blockedUserId: userId }],
      },
      select: { userId: true, blockedUserId: true },
    }),
  ]);
  const hidden = new Set<string>();
  for (const block of blocks) {
    hidden.add(block.userId);
    hidden.add(block.blockedUserId);
  }
  const rows = users.filter((user) => !hidden.has(user.id));
  if (rows.length === 0) return;
  await db.mention.createMany({
    data: rows.map((user) => ({ universityId, sourceType: "BIO", sourceId: userId, mentionedUserId: user.id })),
    skipDuplicates: true,
  });
}

/** Field-level privacy. Same-university is the only possible audience here. */
export function canViewField(
  visibility: Visibility,
  context: { isSelf: boolean; sameUniversity: boolean },
): boolean {
  if (context.isSelf) return true;
  if (visibility === "NOBODY") return false;
  if (visibility === "UNIVERSITY") return context.sameUniversity;
  return context.sameUniversity;
}
