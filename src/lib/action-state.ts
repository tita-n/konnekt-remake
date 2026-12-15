/** Shared shape for server-action form state (client-safe). */
export interface FormState {
  error?: string;
  field?: string;
  message?: string;
  ok?: boolean;
  step?: "email" | "code" | "done";
  email?: string;
  sentAt?: number;
  retryAfter?: number;
  /** Shown exactly once after MFA enrolment; only hashes are stored. */
  recoveryCodes?: string[];
}

export const emptyFormState: FormState = {};
