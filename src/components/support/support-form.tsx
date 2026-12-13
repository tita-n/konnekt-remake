"use client";

import { useActionState } from "react";
import { AlertCircle, Check } from "lucide-react";
import { submitSupportAction } from "@/app/help/actions";
import { emptyFormState } from "@/lib/action-state";
import { SUPPORT_CATEGORIES, SUPPORT_LABELS } from "@/lib/domain/support";
import { Button } from "@/components/ui/button";

export function SupportForm({ email }: { email?: string | null }) {
  const [state, action, pending] = useActionState(submitSupportAction, emptyFormState);

  if (state.ok) {
    return (
      <div className="rounded-card border border-success/40 bg-success-soft p-4">
        <p className="flex items-center gap-2 text-small font-bold text-success">
          <Check aria-hidden="true" className="size-4" /> Message sent
        </p>
        <p className="mt-1 text-small text-fg">
          {state.message} We sent a copy to {state.email ?? "your address"}.
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-3">
      <div>
        <label htmlFor="support-email" className="mb-1 block text-small font-semibold text-fg">
          Your email
        </label>
        <input
          id="support-email"
          name="email"
          type="email"
          required
          defaultValue={email ?? ""}
          autoComplete="email"
          className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
        />
      </div>
      <div>
        <label htmlFor="support-category" className="mb-1 block text-small font-semibold text-fg">
          What is this about?
        </label>
        <select
          id="support-category"
          name="category"
          required
          defaultValue="account"
          className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
        >
          {SUPPORT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {SUPPORT_LABELS[category]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="support-description" className="mb-1 block text-small font-semibold text-fg">
          What happened?
        </label>
        <textarea
          id="support-description"
          name="description"
          required
          minLength={10}
          maxLength={4000}
          rows={6}
          placeholder="Tell us what you were doing, what you expected and what happened instead."
          className="w-full rounded-input border border-border bg-surface px-3 py-2 text-small"
        />
        <p className="mt-1 text-[0.75rem] text-fg-subtle">
          Never include your password, verification code or a photo of your ID. We will never ask for them.
        </p>
      </div>
      {state.error ? (
        <p className="flex items-center gap-1.5 text-small text-danger">
          <AlertCircle aria-hidden="true" className="size-4" /> {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send to a person"}
      </Button>
    </form>
  );
}
