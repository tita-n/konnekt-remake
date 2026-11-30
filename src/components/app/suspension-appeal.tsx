"use client";

import { useActionState } from "react";
import { submitSuspensionAppeal } from "@/app/suspended/actions";
import { emptyFormState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";

export function SuspensionAppeal() {
  const [state, action, pending] = useActionState(submitSuspensionAppeal, emptyFormState);
  if (state.ok) {
    return <p role="status" className="text-small font-semibold text-success">{state.message}</p>;
  }
  return (
    <form action={action} className="space-y-2 text-left">
      <label htmlFor="appeal-message" className="block text-small font-semibold text-fg">
        Appeal this decision
      </label>
      <textarea
        id="appeal-message"
        name="message"
        rows={4}
        minLength={20}
        maxLength={1500}
        required
        placeholder="Explain what happened and why the suspension should be reviewed."
        className="w-full rounded-input border border-border bg-surface px-3 py-2 text-small text-fg placeholder:text-fg-subtle"
      />
      {state.error ? <p role="alert" className="text-small text-danger">{state.error}</p> : null}
      <Button type="submit" loading={pending} size="sm">
        Send appeal
      </Button>
    </form>
  );
}
