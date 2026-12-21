import "server-only";
import { cookies, headers } from "next/headers";
import type { UserStatus } from "@prisma/client";
import { env, isProduction } from "@/lib/env";
import { platformDb } from "@/lib/db/platform";
import { hashIp, hmac, randomToken, safeEqual, sha256 } from "@/lib/crypto";
import { sessionCookieOptions } from "./cookie-options";

export const SESSION_COOKIE = "konnekt_session";
export const CSRF_COOKIE = "konnekt_csrf";

const sessionTtlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

export interface SessionUser {
  id: string;
  universityId: string;
  email: string;
  emailVerified: boolean;
  username: string;
  fullName: string;
  photoUrl: string | null;
  bio: string | null;
  status: UserStatus;
  matricNumber: string | null;
  departmentNodeId: string | null;
  level: number | null;
  isPostgraduate: boolean;
  interests: string[];
  departmentVisibility: "EVERYONE" | "UNIVERSITY" | "NOBODY";
  levelVisibility: "EVERYONE" | "UNIVERSITY" | "NOBODY";
  showEventAttendance: boolean;
  discoverable: boolean;
  whoCanMessage: "EVERYONE" | "FOLLOWING" | "NOBODY";
  readReceipts: boolean;
  activeStatus: boolean;
  followerCount: number;
  followingCount: number;
  createdAt: Date;
  onboardingCompletedAt: Date | null;
  deletedRequestedAt: Date | null;
  purgeAfter: Date | null;
  roles: Array<{ role: string; universityId: string | null; scopeNodeId?: string | null }>;
  /** Cheap viewer-scope token: memberships, blocks, mutes and roles. */
  scopeVersion: string;
  /** The policy version this student accepted; null for an unrecorded legacy row. */
  consentPolicyVersion: string | null;
  /** When this session last passed a second factor; null until it has. */
  mfaVerifiedAt: Date | null;
  /** Loaded with the session so the viewer does not re-query its own node. */
  department?: { id: string; path: string | null; type: string } | null;
  university: {
    id: string;
    name: string;
    shortName: string;
    slug: string;
    logoUrl: string | null;
    accentColor: string;
    status: "WAITLIST" | "ACTIVE" | "OFF";
    labels: unknown;
    featureFlags: unknown;
    idCardEnabled: boolean;
    vouchingEnabled: boolean;
    studentEmailDomains: string[];
    matricPattern: string;
    policyVersion: string;
    timezone: string;
    newAccountWaitHours: number;
    exemptStaff: boolean;
  };
}

/** Suspended and deleting accounts may read the suspended/deletion screen, not the app APIs. */
export function sessionMayUseApp(user: Pick<SessionUser, "status">): boolean {
  return user.status !== "SUSPENDED" && user.status !== "DELETED_PENDING";
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  mfaVerifiedAt: Date | null;
}

function cookieOptions(maxAgeSeconds: number) {
  return sessionCookieOptions(maxAgeSeconds, isProduction);
}

function requestMeta() {
  const h = headers();
  return Promise.resolve(h).then((h) => ({
    userAgent: h.get("user-agent")?.slice(0, 255) ?? null,
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
  }));
}

export async function createSession(userId: string, universityId: string): Promise<string> {
  const token = randomToken(32);
  const meta = await requestMeta();
  const expiresAt = new Date(Date.now() + sessionTtlMs);

  await platformDb.session.create({
    data: {
      userId,
      universityId,
      tokenHash: sha256(token),
      userAgent: meta.userAgent,
      ipHash: hashIp(meta.ip),
      expiresAt,
    },
  });

  const store = await cookies();
  store.set(SESSION_COOKIE, token, cookieOptions(env.SESSION_TTL_DAYS * 24 * 60 * 60));
  // Readable by JS on purpose: the double-submit CSRF token must be readable.
  store.set(CSRF_COOKIE, csrfTokenFor(token), {
    ...cookieOptions(env.SESSION_TTL_DAYS * 24 * 60 * 60),
    httpOnly: false,
  });
  return token;
}

export function csrfTokenFor(sessionToken: string): string {
  return hmac(`csrf:${sessionToken}`);
}

export async function clearSessionCookies(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { ...cookieOptions(0), maxAge: 0 });
  store.set(CSRF_COOKIE, "", { ...cookieOptions(0), httpOnly: false, maxAge: 0 });
}

export async function revokeCurrentSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await platformDb.session.updateMany({
      where: { tokenHash: sha256(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await clearSessionCookies();
}

export async function revokeAllSessions(userId: string, exceptToken?: string): Promise<number> {
  const result = await platformDb.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptToken ? { tokenHash: { not: sha256(exceptToken) } } : {}),
    },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export async function revokeSession(userId: string, sessionId: string): Promise<boolean> {
  const result = await platformDb.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count === 1;
}

/**
 * Resolve a session token against the session and user tables only. Exported
 * separately from the cookie reader so integration tests can prove revoked,
 * expired, deleted and cross-tenant sessions fail without a browser.
 */
export async function loadSessionByToken(token: string): Promise<{ session: SessionRecord; user: SessionUser } | null> {
  // One simple-protocol statement. A Prisma model read with nested relations
  // made several extended-protocol waits; this returns the same shape in one
  // reply. JSON dates are converted back to Date below.
  const rows = await platformDb.$queryRaw<Array<{
    id: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    revokedAt: Date | null;
    lastSeenAt: Date | null;
    mfaVerifiedAt: Date | null;
    user: Record<string, unknown>;
  }>>`
    SELECT s.id, s."userId", s."tokenHash", s."expiresAt", s."revokedAt", s."lastSeenAt", s."mfaVerifiedAt",
      json_build_object(
        'id', u.id,
        'universityId', u."universityId",
        'email', u.email,
        'emailVerified', u."emailVerified",
        'username', u.username,
        'fullName', u."fullName",
        'photoUrl', u."photoUrl",
        'bio', u.bio,
        'status', u.status,
        'matricNumber', u."matricNumber",
        'departmentNodeId', u."departmentNodeId",
        'level', u.level,
        'isPostgraduate', u."isPostgraduate",
        'interests', u.interests,
        'departmentVisibility', u."departmentVisibility",
        'levelVisibility', u."levelVisibility",
        'showEventAttendance', u."showEventAttendance",
        'discoverable', u."discoverable",
        'whoCanMessage', u."whoCanMessage",
        'readReceipts', u."readReceipts",
        'activeStatus', u."activeStatus",
        'followerCount', u."followerCount",
        'followingCount', u."followingCount",
        'createdAt', u."createdAt",
        'onboardingCompletedAt', u."onboardingCompletedAt",
        'deletedRequestedAt', u."deletedRequestedAt",
        'purgeAfter', u."purgeAfter",
        'roles', COALESCE((SELECT json_agg(json_build_object('role', r.role, 'universityId', r."universityId", 'scopeNodeId', r."scopeNodeId")) FROM "RoleAssignment" r WHERE r."userId" = u.id), '[]'::json),
        'scopeVersion', concat_ws(':', u."updatedAt",
          (SELECT count(*)::text || COALESCE(max(cm."updatedAt")::text, '') FROM "CommunityMember" cm WHERE cm."userId" = u.id),
          (SELECT count(*)::text || COALESCE(max(b."createdAt")::text, '') FROM "Block" b WHERE b."userId" = u.id),
          (SELECT count(*)::text || COALESCE(max(f."createdAt")::text, '') FROM "Follow" f WHERE f."followerId" = u.id),
          (SELECT count(*)::text || COALESCE(max(m."createdAt")::text, '') FROM "Mute" m WHERE m."userId" = u.id),
          (SELECT count(*)::text || COALESCE(max(ra."createdAt")::text, '') FROM "RoleAssignment" ra WHERE ra."userId" = u.id)
        ),
        'department', CASE WHEN d.id IS NULL THEN NULL ELSE json_build_object('id', d.id, 'path', d.path, 'type', d.type) END,
        'university', json_build_object(
          'id', un.id, 'name', un.name, 'shortName', un."shortName", 'slug', un.slug,
          'logoUrl', un."logoUrl", 'accentColor', un."accentColor", 'status', un.status,
          'labels', un.labels, 'featureFlags', un."featureFlags", 'idCardEnabled', un."idCardEnabled",
          'vouchingEnabled', un."vouchingEnabled", 'studentEmailDomains', un."studentEmailDomains",
          'matricPattern', un."matricPattern", 'policyVersion', un."policyVersion", 'timezone', un.timezone,
          'newAccountWaitHours', un."newAccountWaitHours", 'exemptStaff', un."exemptStaff"
        ),
        'consentPolicyVersion', u."consentPolicyVersion",
        'mfaVerifiedAt', s."mfaVerifiedAt"
      ) AS user
    FROM "Session" s
    JOIN "User" u ON u.id = s."userId" AND s."universityId" = u."universityId"
    JOIN "University" un ON un.id = u."universityId"
    LEFT JOIN "AcademicNode" d ON d.id = u."departmentNodeId"
    WHERE s."tokenHash" = ${sha256(token)} AND s."revokedAt" IS NULL AND s."expiresAt" > NOW()
    LIMIT 1`;
  const record = rows[0];
  if (!record?.user) return null;
  const rawUser = record.user as Record<string, unknown>;
  for (const key of ["createdAt", "onboardingCompletedAt", "deletedRequestedAt", "purgeAfter", "mfaVerifiedAt"] as const) {
    if (typeof rawUser[key] === "string") rawUser[key] = new Date(rawUser[key] as string);
  }
  const user = rawUser as unknown as SessionUser;
  const session: SessionRecord = {
    id: record.id,
    userId: record.userId,
    tokenHash: record.tokenHash,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt,
    mfaVerifiedAt: record.mfaVerifiedAt,
  };

  // Touch lastSeen at most once an hour per session to avoid write amplification.
  // It must not block the request: the read above is the only auth round trip.
  const lastSeenCutoff = new Date(Date.now() - 60 * 60 * 1000);
  void platformDb.session
    .updateMany({ where: { id: session.id, lastSeenAt: { lt: lastSeenCutoff } }, data: { lastSeenAt: new Date() } })
    .catch(() => undefined);

  return { session, user };
}

/** Resolve the current session, or null. Never throws for a stale cookie. */
export async function getSession(): Promise<{ session: SessionRecord; user: SessionUser } | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return loadSessionByToken(token);
}

/**
 * Double-submit CSRF: the header must equal the readable cookie, and both must
 * derive from the current session token (so a stolen cookie alone is useless
 * without the httpOnly session cookie).
 */
export async function assertCsrf(request: Request): Promise<boolean> {
  const store = await cookies();
  const cookieToken = store.get(CSRF_COOKIE)?.value;
  const sessionToken = store.get(SESSION_COOKIE)?.value;
  const headerToken = request.headers.get("x-konnekt-csrf");
  if (!cookieToken || !sessionToken || !headerToken) return false;
  if (!safeEqual(cookieToken, headerToken)) return false;
  return safeEqual(cookieToken, csrfTokenFor(sessionToken));
}

export async function listSessions(userId: string) {
  return platformDb.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true },
  });
}
