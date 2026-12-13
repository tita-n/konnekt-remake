export const SUPPORT_CATEGORIES = [
  "account",
  "verification",
  "safety",
  "technical",
  "privacy",
  "other",
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_LABELS: Record<SupportCategory, string> = {
  account: "Signing in or my account",
  verification: "Verification",
  safety: "Safety or harassment",
  technical: "Something is broken",
  privacy: "Privacy or my data",
  other: "Something else",
};

export const SUPPORT_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const SUPPORT_STATUS_LABELS: Record<SupportStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};
