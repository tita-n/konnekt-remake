"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { confirmMfaEnrolmentAction } from "@/app/mfa/actions";
import { emptyFormState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";
import { CodeInput } from "@/components/ui/code-input";
import { FormMessage } from "./auth-shell";

export function MfaEnrolForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(confirmMfaEnrolmentAction, emptyFormState);
  const [code, setCode] = useState("");

  if (state.recoveryCodes?.length) {
    return (
      <div className="space-y-4">
        <div className="rounded-card border border-warning/40 bg-warning-soft p-4">
          <p className="text-small font-bold text-fg">Save these recovery codes now</p>
          <p className="mt-1 text-small text-fg-muted">
            Each code works once if you lose your phone. They are shown only this once; we store hashes, not the
            codes.
          </p>
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-small text-fg">
            {state.recoveryCodes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
        </div>
        <Link
          href={next}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-button bg-accent px-4 text-small font-semibold text-accent-fg"
        >
          I have saved them — continue
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <input type="hidden" name="code" value={code} />
        <CodeInput value={code} onChange={setCode} label="Code from your app" error={state.error} autoFocus />
        <Button
          type="submit"
          fullWidth
          size="lg"
          loading={pending}
          loadingLabel="Confirming…"
          disabled={code.length !== 6}
        >
          Turn on two-factor authentication
        </Button>
      </form>
      <FormMessage error={state.error} />
    </div>
  );
}
