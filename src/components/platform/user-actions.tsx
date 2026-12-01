"use client";

import { useActionState } from "react";
import { AlertCircle, Check, ShieldMinus, ShieldPlus, UserCheck, UserX } from "lucide-react";
import {
  platformGrantRoleAction,
  platformRevokeRoleAction,
  platformUserStatusAction,
} from "@/app/platform/actions";
import { emptyFormState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";

function Feedback({ error, ok, message }: { error?: string; ok?: boolean; message?: string }) {
  if (error) {
    return <p role="alert" className="flex items-start gap-1.5 text-small text-danger"><AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> {error}</p>;
  }
  if (ok) {
    return <p role="status" className="flex items-center gap-1.5 text-small font-semibold text-success"><Check aria-hidden="true" className="size-4" /> {message}</p>;
  }
  return null;
}

export function PlatformUserActions({
  userId,
  status,
  canSuspend,
  canReinstate,
  canManageRoles,
  grantableRoles,
  roles,
}: {
  userId: string;
  status: string;
  canSuspend: boolean;
  canReinstate: boolean;
  canManageRoles: boolean;
  grantableRoles: string[];
  roles: Array<{ id: string; role: string }>;
}) {
  const [statusState, statusAction, statusPending] = useActionState(platformUserStatusAction, emptyFormState);
  const [grantState, grantAction, grantPending] = useActionState(platformGrantRoleAction, emptyFormState);
  const [revokeState, revokeAction, revokePending] = useActionState(platformRevokeRoleAction, emptyFormState);
  const revocableRoles = roles.filter((role) => role.role !== "PLATFORM_ADMIN");

  return (
    <div className="space-y-4">
      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-h3 text-fg">Account status</h2>
        <p className="mt-1 text-small text-fg-muted">Suspension revokes every live session. The reason is visible to the account holder.</p>
        {canSuspend ? (
          <form action={statusAction} className="mt-3 space-y-3">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="target" value="SUSPENDED" />
            <div>
              <label htmlFor="suspend-reason" className="mb-1 block text-small font-semibold text-fg">Reason</label>
              <textarea id="suspend-reason" name="reason" rows={3} required minLength={3} maxLength={300} className="w-full rounded-input border border-border bg-surface px-3 py-2 text-small" />
            </div>
            <div>
              <label htmlFor="suspend-until" className="mb-1 block text-small font-semibold text-fg">Ends on (optional)</label>
              <input id="suspend-until" name="until" type="date" className="h-10 w-full rounded-input border border-border bg-surface px-3 text-small" />
            </div>
            <Feedback error={statusState.error} ok={statusState.ok} message={statusState.message} />
            <Button type="submit" variant="destructive" loading={statusPending}>
              <UserX aria-hidden="true" className="size-4" /> Suspend account
            </Button>
          </form>
        ) : null}
        {canReinstate ? (
          <form action={statusAction} className="mt-3 space-y-3">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="target" value="VERIFIED" />
            <div>
              <label htmlFor="reinstate-reason" className="mb-1 block text-small font-semibold text-fg">Reason</label>
              <textarea id="reinstate-reason" name="reason" rows={3} required minLength={3} maxLength={300} className="w-full rounded-input border border-border bg-surface px-3 py-2 text-small" />
            </div>
            <Feedback error={statusState.error} ok={statusState.ok} message={statusState.message} />
            <Button type="submit" loading={statusPending}>
              <UserCheck aria-hidden="true" className="size-4" /> Reinstate account
            </Button>
          </form>
        ) : null}
        {!canSuspend && !canReinstate ? (
          <p className="mt-3 text-small text-fg-muted">
            {status === "SUSPENDED" ? "You cannot reinstate this account." : "No status action is available to you for this account."}
          </p>
        ) : null}
      </section>

      {canManageRoles ? (
        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Roles</h2>
          <p className="mt-1 text-small text-fg-muted">You can only grant or remove roles below your own rank. Role changes revoke live sessions.</p>
          {grantableRoles.length > 0 ? (
            <form action={grantAction} className="mt-3 space-y-3">
              <input type="hidden" name="userId" value={userId} />
              <div>
                <label htmlFor="grant-role" className="mb-1 block text-small font-semibold text-fg">Grant role</label>
                <select id="grant-role" name="role" className="h-10 w-full rounded-input border border-border bg-surface px-3 text-small">
                  {grantableRoles.map((role) => <option key={role} value={role}>{role.replaceAll("_", " ").toLowerCase()}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="grant-reason" className="mb-1 block text-small font-semibold text-fg">Reason</label>
                <textarea id="grant-reason" name="reason" rows={2} required minLength={3} maxLength={300} className="w-full rounded-input border border-border bg-surface px-3 py-2 text-small" />
              </div>
              <Feedback error={grantState.error} ok={grantState.ok} message={grantState.message} />
              <Button type="submit" loading={grantPending} size="sm">
                <ShieldPlus aria-hidden="true" className="size-4" /> Grant role
              </Button>
            </form>
          ) : null}
          {revocableRoles.length > 0 ? (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-2 text-small font-semibold text-fg">Remove a role</p>
              {revocableRoles.map((role) => (
                <form key={role.id} action={revokeAction} className="mb-2 flex flex-wrap items-end gap-2 last:mb-0">
                  <input type="hidden" name="userId" value={userId} />
                  <input type="hidden" name="assignmentId" value={role.id} />
                  <span className="min-w-24 text-small text-fg">{role.role.replaceAll("_", " ").toLowerCase()}</span>
                  <label className="sr-only" htmlFor={`revoke-reason-${role.id}`}>Reason for removing {role.role}</label>
                  <input id={`revoke-reason-${role.id}`} name="reason" required minLength={3} maxLength={300} placeholder="Reason" className="h-9 min-w-0 flex-1 rounded-input border border-border bg-surface px-2 text-small" />
                  <Button type="submit" variant="ghost" size="sm" loading={revokePending}>
                    <ShieldMinus aria-hidden="true" className="size-4" /> Remove
                  </Button>
                </form>
              ))}
              <Feedback error={revokeState.error} ok={revokeState.ok} message={revokeState.message} />
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
