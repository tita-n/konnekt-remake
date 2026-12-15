import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env, hasRedis, isProduction } from "@/lib/env";
import { recordRedisCommand } from "@/lib/perf/trace";

/**
 * Sliding-window rate limits. Redis in deployed environments; an in-process
 * store in dev/test. If Redis is configured but unreachable we fail closed
 * rather than silently removing protection.
 */
export interface Policy {
  limit: number;
  windowSeconds: number;
}

export const POLICIES = {
  signup: { limit: 5, windowSeconds: 60 * 60 },
  login: { limit: 10, windowSeconds: 10 * 60 },
  loginIdentifier: { limit: 5, windowSeconds: 10 * 60 },
  passwordResetRequest: { limit: 3, windowSeconds: 60 * 60 },
  passwordResetComplete: { limit: 10, windowSeconds: 60 * 60 },
  emailCodeSend: { limit: 3, windowSeconds: 10 * 60 },
  emailCodeSendIp: { limit: 10, windowSeconds: 60 * 60 },
  emailCodeVerify: { limit: 6, windowSeconds: 10 * 60 },
  upload: { limit: 12, windowSeconds: 60 * 60 },
  usernameCheck: { limit: 60, windowSeconds: 60 },
  vouchRequest: { limit: 3, windowSeconds: 24 * 60 * 60 },
  waitlist: { limit: 5, windowSeconds: 60 * 60 },
  adminMutation: { limit: 120, windowSeconds: 60 },
  dataExport: { limit: 3, windowSeconds: 24 * 60 * 60 },
  perfIngest: { limit: 60, windowSeconds: 60 },
  postCreate: { limit: 20, windowSeconds: 60 * 60 },
  postCreateDaily: { limit: 100, windowSeconds: 24 * 60 * 60 },
  /** Officers and staff: broad level-targeted posts have their own budget. */
  advancedAudiencePost: { limit: 10, windowSeconds: 24 * 60 * 60 },
  repost: { limit: 60, windowSeconds: 60 * 60 },
  draftSave: { limit: 120, windowSeconds: 60 * 60 },
  commentCreate: { limit: 10, windowSeconds: 60 },
  commentCreateHourly: { limit: 120, windowSeconds: 60 * 60 },
  commentCreateDaily: { limit: 500, windowSeconds: 24 * 60 * 60 },
  reaction: { limit: 120, windowSeconds: 60 },
  report: { limit: 20, windowSeconds: 24 * 60 * 60 },
  pollVote: { limit: 60, windowSeconds: 60 * 60 },
  communityCreate: { limit: 3, windowSeconds: 24 * 60 * 60 },
  communityJoin: { limit: 20, windowSeconds: 24 * 60 * 60 },
  communityInvite: { limit: 50, windowSeconds: 24 * 60 * 60 },
  communityMemberAction: { limit: 120, windowSeconds: 60 * 60 },
  communityResource: { limit: 20, windowSeconds: 24 * 60 * 60 },
  communityNameCheck: { limit: 120, windowSeconds: 60 },
  uploadSign: { limit: 40, windowSeconds: 60 * 60 },
  mentionSearch: { limit: 120, windowSeconds: 60 },
  // Accounts younger than 24 hours get a reduced budget under a separate key,
  // so the stricter window can never inherit a cached looser limiter.
  postCreateYoung: { limit: 5, windowSeconds: 60 * 60 },
  postCreateDailyYoung: { limit: 20, windowSeconds: 24 * 60 * 60 },
  commentCreateYoung: { limit: 5, windowSeconds: 60 },
  commentCreateHourlyYoung: { limit: 60, windowSeconds: 60 * 60 },
  commentCreateDailyYoung: { limit: 200, windowSeconds: 24 * 60 * 60 },
  reactionYoung: { limit: 60, windowSeconds: 60 },
  reportYoung: { limit: 5, windowSeconds: 24 * 60 * 60 },
  pollVoteYoung: { limit: 30, windowSeconds: 60 * 60 },
  eventCreate: { limit: 3, windowSeconds: 24 * 60 * 60 },
  eventRsvp: { limit: 60, windowSeconds: 60 * 60 },
  eventComment: { limit: 5, windowSeconds: 60 },
  eventCommentHourly: { limit: 60, windowSeconds: 60 * 60 },
  eventUpdate: { limit: 20, windowSeconds: 60 * 60 },
  eventCheckIn: { limit: 600, windowSeconds: 60 * 60 },
  eventTicketRegenerate: { limit: 5, windowSeconds: 24 * 60 * 60 },
  eventCsvExport: { limit: 10, windowSeconds: 24 * 60 * 60 },
  eventShareCard: { limit: 20, windowSeconds: 60 * 60 },
  announcementCreate: { limit: 10, windowSeconds: 24 * 60 * 60 },
  announcementCritical: { limit: 2, windowSeconds: 24 * 60 * 60 },
  announcementAck: { limit: 120, windowSeconds: 60 * 60 },
  announcementCron: { limit: 30, windowSeconds: 10 * 60 },
  accountPurgeCron: { limit: 30, windowSeconds: 10 * 60 },
  follow: { limit: 100, windowSeconds: 24 * 60 * 60 },
  followYoung: { limit: 20, windowSeconds: 24 * 60 * 60 },
  // A page load, a chip switch and a few searches are one human burst. The
  // audit's 5-way concurrency showed 120/min rejecting real page loads, which
  // a server component then renders as a 500. Per-instance only; still a cap.
  peopleDiscovery: { limit: 600, windowSeconds: 60 },
  messageBurst: { limit: 20, windowSeconds: 60 },
  messageHourly: { limit: 600, windowSeconds: 60 * 60 },
  messageDaily: { limit: 3_000, windowSeconds: 24 * 60 * 60 },
  newConversationDaily: { limit: 20, windowSeconds: 24 * 60 * 60 },
  newConversationYoung: { limit: 5, windowSeconds: 24 * 60 * 60 },
  groupCreate: { limit: 5, windowSeconds: 24 * 60 * 60 },
  groupMemberAction: { limit: 120, windowSeconds: 60 * 60 },
  messageEdit: { limit: 60, windowSeconds: 60 * 60 },
  messageReaction: { limit: 120, windowSeconds: 60 },
  messageUpload: { limit: 20, windowSeconds: 60 * 60 },
  messageReport: { limit: 20, windowSeconds: 24 * 60 * 60 },
  // Realtime: token minting is cheap but must not become a key-spraying proxy;
  // sync polling is per device and deliberately generous while catching up.
  realtimeToken: { limit: 30, windowSeconds: 60 * 60 },
  inboxSync: { limit: 240, windowSeconds: 60 },
  // Notification reads are page loads and bell refreshes; they never touch
  // Redis. Writes (marking read, settings, subscriptions, test pushes) do.
  notificationCount: { limit: 600, windowSeconds: 60 },
  notificationRead: { limit: 240, windowSeconds: 60 },
  notificationPreference: { limit: 60, windowSeconds: 60 },
  pushSubscribe: { limit: 20, windowSeconds: 60 * 60 },
  testNotification: { limit: 5, windowSeconds: 24 * 60 * 60 },
  notificationDispatcher: { limit: 30, windowSeconds: 10 * 60 },
  eventReminderCron: { limit: 30, windowSeconds: 10 * 60 },
  support: { limit: 5, windowSeconds: 60 * 60 },
  mfaVerify: { limit: 5, windowSeconds: 10 * 60 },
} as const satisfies Record<string, Policy>;

export type PolicyName = keyof typeof POLICIES;

export type PolicyKind = "read" | "write";

/**
 * Every policy is classified by what it protects. `read` means a GET handler
 * or page loader that only returns data: those must keep rendering when Redis
 * is unhealthy, so their burst limit is per-instance. `write` covers
 * mutations, authentication, verification, uploads and expensive exports;
 * those keep the shared Redis window and fail closed.
 *
 * Two GET handlers are deliberately writes: data and attendee exports write
 * an audit row, and minting a realtime token is a credential operation.
 */
export const POLICY_KINDS = {
  signup: "write",
  login: "write",
  loginIdentifier: "write",
  passwordResetRequest: "write",
  passwordResetComplete: "write",
  emailCodeSend: "write",
  emailCodeSendIp: "write",
  emailCodeVerify: "write",
  upload: "write",
  usernameCheck: "read",
  vouchRequest: "write",
  waitlist: "write",
  adminMutation: "write",
  dataExport: "write",
  perfIngest: "write",
  postCreate: "write",
  postCreateDaily: "write",
  advancedAudiencePost: "write",
  repost: "write",
  draftSave: "write",
  commentCreate: "write",
  commentCreateHourly: "write",
  commentCreateDaily: "write",
  reaction: "write",
  report: "write",
  pollVote: "write",
  communityCreate: "write",
  communityJoin: "write",
  communityInvite: "write",
  communityMemberAction: "write",
  communityResource: "write",
  communityNameCheck: "read",
  uploadSign: "write",
  mentionSearch: "read",
  postCreateYoung: "write",
  postCreateDailyYoung: "write",
  commentCreateYoung: "write",
  commentCreateHourlyYoung: "write",
  commentCreateDailyYoung: "write",
  reactionYoung: "write",
  reportYoung: "write",
  pollVoteYoung: "write",
  eventCreate: "write",
  eventRsvp: "write",
  eventComment: "write",
  eventCommentHourly: "write",
  eventUpdate: "write",
  eventCheckIn: "write",
  eventTicketRegenerate: "write",
  eventShareCard: "write",
  eventCsvExport: "write",
  announcementCreate: "write",
  announcementCritical: "write",
  announcementAck: "write",
  announcementCron: "write",
  accountPurgeCron: "write",
  follow: "write",
  followYoung: "write",
  peopleDiscovery: "read",
  messageBurst: "write",
  messageHourly: "write",
  messageDaily: "write",
  newConversationDaily: "write",
  newConversationYoung: "write",
  groupCreate: "write",
  groupMemberAction: "write",
  messageEdit: "write",
  messageReaction: "write",
  messageUpload: "write",
  messageReport: "write",
  realtimeToken: "write",
  inboxSync: "read",
  notificationCount: "read",
  notificationRead: "write",
  notificationPreference: "write",
  pushSubscribe: "write",
  testNotification: "write",
  notificationDispatcher: "write",
  eventReminderCron: "write",
  support: "write",
  mfaVerify: "write",
} as const satisfies Record<PolicyName, PolicyKind>;

export interface LimitResult {
  success: boolean;
  remaining: number;
  resetSeconds: number;
}

export interface LimitOptions {
  /** Staff get a larger content budget. Authentication limits never use this. */
  multiplier?: number;
  /** Short bursts stay in the per-instance memory layer and skip Redis. */
  memoryOnly?: boolean;
}

/**
 * Content policies use the local bucket for minute windows so normal typing and
 * reactions do not spend Redis commands. Hourly and daily windows still use the
 * shared store, which is what stops a bot spread across instances.
 */
export const MEMORY_ONLY_POLICIES = new Set<PolicyName>([
  "commentCreate",
  "commentCreateYoung",
  "reaction",
  "reactionYoung",
  "communityNameCheck",
  "mentionSearch",
  "usernameCheck",
  "adminMutation",
  // Read policies. A GET handler or page loader must never 500 just because
  // the shared Redis store is unreachable or misconfigured.
  "peopleDiscovery",
  "inboxSync",
  "notificationCount",
]);

/** Read policies are always memory-only, even if the set above drifts. */
export function isReadPolicy(name: PolicyName): boolean {
  return POLICY_KINDS[name] === "read";
}

function scaled(policy: Policy, multiplier: number): Policy {
  return { ...policy, limit: Math.max(1, Math.floor(policy.limit * multiplier)) };
}

const memory = new Map<string, number[]>();

function memoryLimit(key: string, policy: Policy): LimitResult {
  const now = Date.now();
  const windowStart = now - policy.windowSeconds * 1000;
  const existing = (memory.get(key) ?? []).filter((t) => t > windowStart);
  const success = existing.length < policy.limit;
  if (success) existing.push(now);
  memory.set(key, existing);
  if (memory.size > 5000) {
    for (const [k, hits] of memory) {
      if (hits.every((t) => t <= windowStart)) memory.delete(k);
    }
  }
  const oldest = existing[0] ?? now;
  return {
    success,
    remaining: Math.max(0, policy.limit - existing.length),
    resetSeconds: Math.max(1, Math.ceil((oldest + policy.windowSeconds * 1000 - now) / 1000)),
  };
}

let redis: Redis | null = null;
const limiters = new Map<string, Ratelimit>();

// If Redis is unhealthy, stop hammering it on every request. The breaker is
// per instance and only changes how fast a failing store is retried; the
// failure policy stays fail-closed in production.
const BREAKER_FAILURES = 3;
const BREAKER_MS = 5_000;
let redisFailures = 0;
let redisOpenUntil = 0;

function breakerOpen(): boolean {
  return Date.now() < redisOpenUntil;
}

function recordRedisFailure(): void {
  redisFailures += 1;
  if (redisFailures >= BREAKER_FAILURES) {
    redisOpenUntil = Date.now() + BREAKER_MS;
    redisFailures = 0;
  }
}

function recordRedisSuccess(): void {
  redisFailures = 0;
  redisOpenUntil = 0;
}

function limiterFor(name: PolicyName, policy: Policy): Ratelimit | null {
  if (!hasRedis) return null;
  const cached = limiters.get(name);
  if (cached) return cached;
  redis ??= new Redis({ url: env.UPSTASH_REDIS_REST_URL!, token: env.UPSTASH_REDIS_REST_TOKEN! });
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(policy.limit, `${policy.windowSeconds} s`),
    prefix: `konnekt:rl:${name}`,
    analytics: false,
  });
  limiters.set(name, limiter);
  return limiter;
}

/**
 * Stricter limits for accounts younger than 24 hours. The caller passes a
 * reduced policy for new accounts; the same sliding-window machinery applies.
 */
export async function rateLimitWithPolicy(
  name: PolicyName,
  policy: Policy,
  identifier: string,
): Promise<LimitResult> {
  return limitInternal(name, policy, identifier);
}

export async function rateLimit(
  name: PolicyName,
  identifier: string,
  options: LimitOptions = {},
): Promise<LimitResult> {
  const multiplier = (options.multiplier ?? 1) * (env.RATE_LIMIT_MULTIPLIER ?? 1);
  return limitInternal(
    name,
    scaled(POLICIES[name], multiplier),
    identifier,
    options.memoryOnly || isReadPolicy(name) || MEMORY_ONLY_POLICIES.has(name),
  );
}

async function limitInternal(
  name: PolicyName,
  policy: Policy,
  identifier: string,
  memoryOnly = false,
): Promise<LimitResult> {
  if (memoryOnly) return memoryLimit(`${name}:${identifier}`, policy);
  const limiter = limiterFor(name, policy);
  if (!limiter) {
    if (isProduction) {
      // Should be unreachable: env validation requires Redis in production.
      console.error("[security] rate limiter unavailable in production; denying request");
      return { success: false, remaining: 0, resetSeconds: 60 };
    }
    return memoryLimit(`${name}:${identifier}`, policy);
  }
  // Local burst layer: it can only deny earlier than Redis, never allow more.
  // Abusive traffic stops reaching Redis once this instance's bucket is full.
  const local = memoryLimit(`${name}:${identifier}`, policy);
  if (!local.success) return local;
  if (breakerOpen()) {
    console.error("[security] rate limiter circuit open; denying request");
    return { success: false, remaining: 0, resetSeconds: Math.ceil((redisOpenUntil - Date.now()) / 1000) || 1 };
  }
  try {
    const start = process.hrtime.bigint();
    const result = await limiter.limit(identifier);
    const end = process.hrtime.bigint();
    recordRedisSuccess();
    recordRedisCommand(Number(end - start) / 1_000_000, Number(start) / 1_000_000);
    return {
      success: result.success,
      remaining: result.remaining,
      resetSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
    };
  } catch (error) {
    recordRedisFailure();
    console.error("[security] rate limiter error", error instanceof Error ? error.message : "unknown");
    return isProduction
      ? { success: false, remaining: 0, resetSeconds: 60 }
      : memoryLimit(`${name}:${identifier}`, policy);
  }
}

/** Reset a policy counter, used after a successful login to clear backoff. */
export async function resetRateLimit(name: PolicyName, identifier: string): Promise<void> {
  const limiter = limiterFor(name, POLICIES[name]);
  if (limiter) {
    const start = process.hrtime.bigint();
    await limiter.resetUsedTokens(identifier)
      .catch(() => undefined)
      .finally(() => {
        const end = process.hrtime.bigint();
        recordRedisCommand(Number(end - start) / 1_000_000, Number(start) / 1_000_000);
      });
  } else {
    memory.delete(`${name}:${identifier}`);
  }
}

/** Test helper: clear the in-memory limiter store. */
export function __resetMemoryRateLimits(): void {
  memory.clear();
}
