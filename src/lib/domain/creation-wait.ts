/**
 * Per-university creation wait for new accounts. The server is the authority;
 * the same helper feeds banners and disabled controls so a student never fills
 * a form that cannot be submitted.
 */

export const DEFAULT_NEW_ACCOUNT_WAIT_HOURS = 24;
export const MAX_NEW_ACCOUNT_WAIT_HOURS = 72;

export interface CreationWaitPolicy {
  newAccountWaitHours: number;
  exemptStaff: boolean;
}

export interface CreationWaitSubject {
  createdAt: Date | string;
  /** Staff roles named by the policy, plus platform admin. */
  isExemptStaff: boolean;
  /** Account was verified through ID-card/vouch reviewer approval. */
  reviewerVerified: boolean;
}

export type CreationKind = "community" | "event";

export interface CreationWaitState {
  locked: boolean;
  waitHours: number;
  /** ISO instant when creation unlocks, or null when already unlocked/exempt. */
  unlocksAt: string | null;
  /** Human banner copy with the exact local unlock time. */
  message: string | null;
}

export function clampWaitHours(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_NEW_ACCOUNT_WAIT_HOURS;
  return Math.min(MAX_NEW_ACCOUNT_WAIT_HOURS, Math.max(0, Math.round(value)));
}

export function isCreationWaitExempt(policy: CreationWaitPolicy, subject: CreationWaitSubject): boolean {
  if (!policy.exemptStaff) return false;
  return subject.isExemptStaff || subject.reviewerVerified;
}

export function creationUnlocksAt(
  policy: CreationWaitPolicy,
  subject: CreationWaitSubject,
): Date | null {
  if (isCreationWaitExempt(policy, subject)) return null;
  const waitHours = clampWaitHours(policy.newAccountWaitHours);
  if (waitHours <= 0) return null;
  const created = subject.createdAt instanceof Date ? subject.createdAt : new Date(subject.createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return new Date(created.getTime() + waitHours * 60 * 60 * 1000);
}

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function formatUnlockTime(unlocksAt: Date, timeZone: string, now: Date = new Date()): string {
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(unlocksAt);
  const today = dayKey(now, timeZone);
  const unlockDay = dayKey(unlocksAt, timeZone);
  const tomorrowDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  if (unlockDay === today) return `today at ${time}`;
  if (unlockDay === dayKey(tomorrowDate, timeZone)) return `tomorrow at ${time}`;
  const date = new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric", month: "long" }).format(unlocksAt);
  return `on ${date} at ${time}`;
}

export function creationWaitMessage(kind: CreationKind, unlocksAt: Date, timeZone: string, now: Date = new Date()): string {
  const verb = kind === "community" ? "create communities" : "create events";
  return `You can ${verb} from ${formatUnlockTime(unlocksAt, timeZone, now)}.`;
}

export function getCreationWaitState(input: {
  policy: CreationWaitPolicy;
  subject: CreationWaitSubject;
  timeZone: string;
  now?: Date;
  kind?: CreationKind;
}): CreationWaitState {
  const now = input.now ?? new Date();
  const waitHours = clampWaitHours(input.policy.newAccountWaitHours);
  const unlocks = creationUnlocksAt(input.policy, input.subject);
  if (!unlocks || unlocks.getTime() <= now.getTime()) {
    return { locked: false, waitHours, unlocksAt: null, message: null };
  }
  const kind = input.kind ?? "community";
  return {
    locked: true,
    waitHours,
    unlocksAt: unlocks.toISOString(),
    message: creationWaitMessage(kind, unlocks, input.timeZone, now),
  };
}

/** Server-side guard shared by community and event creation. */
export function assertCreationAllowed(input: {
  policy: CreationWaitPolicy;
  subject: CreationWaitSubject;
  timeZone: string;
  kind: CreationKind;
  now?: Date;
}): Date | null {
  const state = getCreationWaitState({ ...input, now: input.now });
  if (!state.locked || !state.unlocksAt) return null;
  return new Date(state.unlocksAt);
}

/** Copy for the Create sheet, where both options are locked until the same time. */
export function createSheetWaitLabel(unlocksAt: string, timeZone: string, now: Date = new Date()): string {
  return `You can create communities and events from ${formatUnlockTime(new Date(unlocksAt), timeZone, now)}.`;
}
