"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { TextArea } from "@/components/ui/form-controls";
import { moderateMessageReportAction, type MessageModerationState } from "@/app/admin/message-reports/actions";

const initialState: MessageModerationState = {};

export function MessageReportActionForm({ reportId }: { reportId: string }) {
  const [state, action, pending] = useActionState(moderateMessageReportAction, initialState);
  const [decision, setDecision] = useState<"KEEP" | "REMOVE">("KEEP");

  return (
    <form action={action} className="mt-4 space-y-3 border-t border-border pt-4">
      <input type="hidden" name="reportId" value={reportId} />
      <input type="hidden" name="decision" value={decision} />
      <fieldset>
        <legend className="text-small font-semibold text-fg">Decision</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(
            [
              { value: "KEEP", label: "Keep messages" },
              { value: "REMOVE", label: "Remove messages" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={decision === option.value}
              onClick={() => setDecision(option.value)}
              className={`min-h-11 rounded-button border px-4 text-small font-semibold ${
                decision === option.value
                  ? "border-accent bg-accent-soft text-accent-soft-fg"
                  : "border-border bg-surface text-fg-muted"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
      <TextArea
        label="Reason (required)"
        name="reason"
        required
        minLength={8}
        maxLength={500}
        placeholder="What did you decide and why?"
      />
      {state.error ? <p className="text-small text-danger">{state.error}</p> : null}
      {state.ok ? <p className="text-small text-success">{state.ok}</p> : null}
      <Button type="submit" variant={decision === "REMOVE" ? "destructive" : "primary"} loading={pending}>
        Record decision
      </Button>
    </form>
  );
}
