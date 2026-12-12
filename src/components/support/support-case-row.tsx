"use client";

import { useActionState } from "react";
import { updateUniversitySupportCaseAction } from "@/app/admin/support/actions";
import { updatePlatformSupportCaseAction } from "@/app/platform/support/actions";
import { emptyFormState } from "@/lib/action-state";
import { SUPPORT_STATUSES, SUPPORT_STATUS_LABELS, type SupportStatus } from "@/lib/domain/support";
import { Button } from "@/components/ui/button";

export function SupportCaseRow({
  mode,
  supportCase,
}: {
  mode: "university" | "platform";
  supportCase: {
    id: string;
    email: string;
    category: string;
    description: string;
    status: SupportStatus;
    internalNotes: string | null;
    createdAt: Date;
  };
}) {
  const [state, action, pending] = useActionState(
    mode === "university" ? updateUniversitySupportCaseAction : updatePlatformSupportCaseAction,
    emptyFormState,
  );
  return (
    <article className="rounded-card border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-small font-bold text-fg">
            {supportCase.category} · {supportCase.email}
          </p>
          <p className="text-[0.75rem] text-fg-subtle">
            {supportCase.createdAt.toLocaleString()} · {supportCase.id}
          </p>
        </div>
        <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[0.75rem] font-semibold text-fg-muted">
          {SUPPORT_STATUS_LABELS[supportCase.status]}
        </span>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-small text-fg">{supportCase.description}</p>
      <form action={action} className="mt-3 grid grid-cols-[minmax(0,1fr)] items-end gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
        <input type="hidden" name="caseId" value={supportCase.id} />
        <div>
          <label htmlFor={`status-${supportCase.id}`} className="mb-1 block text-[0.75rem] font-semibold text-fg-muted">
            Status
          </label>
          <select
            id={`status-${supportCase.id}`}
            name="status"
            defaultValue={supportCase.status}
            className="h-10 w-full rounded-input border border-border bg-surface px-2 text-small"
          >
            {SUPPORT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {SUPPORT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`notes-${supportCase.id}`} className="mb-1 block text-[0.75rem] font-semibold text-fg-muted">
            Internal note (never shown to the student)
          </label>
          <input
            id={`notes-${supportCase.id}`}
            name="notes"
            defaultValue={supportCase.internalNotes ?? ""}
            maxLength={4000}
            className="h-10 w-full rounded-input border border-border bg-surface px-2 text-small"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </form>
      {state.error || state.message ? (
        <p className={state.error ? "mt-2 text-small text-danger" : "mt-2 text-small text-success"}>
          {state.error ?? state.message}
        </p>
      ) : null}
    </article>
  );
}
