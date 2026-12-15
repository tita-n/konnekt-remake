"use client";

import { useActionState } from "react";
import { verifyMfaAction } from "@/app/mfa/actions";
import { emptyFormState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormMessage } from "./auth-shell";

export function MfaVerifyForm({ next, stepUp }: { next: string; stepUp: boolean }) {
  const [state, action, pending] = useActionState(verifyMfaAction, emptyFormState);
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="stepUp" value={stepUp ? "1" : "0"} />
        <div>
          <label htmlFor="mfa-code" className="mb-1 block text-small font-semibold text-fg">
            Authentication code
          </label>
          <Input
            id="mfa-code"
            name="code"
            autoComplete="one-time-code"
            autoFocus
            spellCheck={false}
            placeholder="123456 or a recovery code"
          />
          <p className="mt-1 text-[0.75rem] text-fg-subtle">
            Six digits from your authenticator app, or one unused recovery code.
          </p>
        </div>
        <Button type="submit" fullWidth size="lg" loading={pending} loadingLabel="Checking…">
          Verify and continue
        </Button>
      </form>
      <FormMessage error={state.error} />
    </div>
  );
}
