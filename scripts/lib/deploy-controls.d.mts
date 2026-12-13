export const DEFAULT_APPROVAL_WINDOW_MINUTES: number;
export const LOG_MARKER: string;

export interface ParsedApprovers {
  approvers: string[];
  invalid: string[];
}

export interface ApprovalMatch {
  approver: string;
  approvedAt: string;
  commentUrl: string | null;
}

export interface DeployControl {
  control: string;
  active: boolean;
  detail: string;
}

export function parseApprovers(value: unknown): ParsedApprovers;
export function isApprover(login: string | undefined | null, approvers: string[]): boolean;
export function findApproval(
  comments: Array<{ body?: string; created_at?: string; html_url?: string; user?: { login?: string } }> | null | undefined,
  options: { code: string; approvers: string[]; since?: string },
): ApprovalMatch | null;
export function describeDeployControls(options?: {
  approvers?: string[];
  requiredReviewers?: boolean | null;
}): DeployControl[];
export function formatDeployControls(controls: DeployControl[]): string;
