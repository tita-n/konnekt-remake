"use client";

import { useActionState } from "react";
import { AlertCircle, Check } from "lucide-react";
import { setControlsAction, setUniversityBrakesAction } from "@/app/platform/actions";
import { emptyFormState } from "@/lib/action-state";
import { FEATURE_KEYS, FEATURE_LABELS, type FeatureKey } from "@/lib/domain/brakes";
import { Button } from "@/components/ui/button";

function Feedback({ error, message }: { error?: string; message?: string }) {
  if (!error && !message) return null;
  return (
    <p className={error ? "flex items-center gap-1.5 text-small text-danger" : "flex items-center gap-1.5 text-small text-success"}>
      {error ? <AlertCircle aria-hidden="true" className="size-4" /> : <Check aria-hidden="true" className="size-4" />}
      {error ?? message}
    </p>
  );
}

function Switch({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-input border border-border px-3 py-2 text-small">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-4 accent-[var(--accent)]" />
      <span className="font-semibold text-fg">{label}</span>
    </label>
  );
}

export function PlatformControlsForm({
  readOnly,
  features,
  bannerMessage,
  bannerSeverity,
}: {
  readOnly: boolean;
  features: Partial<Record<FeatureKey, boolean>>;
  bannerMessage: string | null;
  bannerSeverity: string;
}) {
  const [state, action, pending] = useActionState(setControlsAction, emptyFormState);
  return (
    <form action={action} className="space-y-4">
      <label className="flex items-start gap-3 rounded-card border border-danger/40 bg-danger-soft p-3">
        <input type="checkbox" name="readOnly" defaultChecked={readOnly} className="mt-0.5 size-4 accent-[var(--danger)]" />
        <span>
          <span className="block text-small font-bold text-danger">Global read-only mode</span>
          <span className="block text-[0.75rem] text-fg-muted">
            Refuses every write except signing in, account export, account deletion, appeals and support.
          </span>
        </span>
      </label>

      <fieldset>
        <legend className="mb-2 text-small font-bold text-fg">Global kill switches</legend>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
          {FEATURE_KEYS.map((key) => (
            <Switch key={key} name={`feature_${key}`} label={FEATURE_LABELS[key]} defaultChecked={features[key] !== false} />
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[2fr_1fr]">
        <div>
          <label htmlFor="bannerMessage" className="mb-1 block text-small font-semibold text-fg">
            Site-wide notice (optional)
          </label>
          <input
            id="bannerMessage"
            name="bannerMessage"
            maxLength={280}
            defaultValue={bannerMessage ?? ""}
            placeholder="Planned maintenance tonight from 11pm"
            className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
          />
        </div>
        <div>
          <label htmlFor="bannerSeverity" className="mb-1 block text-small font-semibold text-fg">
            Severity
          </label>
          <select
            id="bannerSeverity"
            name="bannerSeverity"
            defaultValue={bannerSeverity}
            className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
          >
            <option value="INFO">Info</option>
            <option value="WARNING">Warning</option>
            <option value="CRITICAL">Critical</option>
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="controls-reason" className="mb-1 block text-small font-semibold text-fg">
          Reason (required, audit log)
        </label>
        <input
          id="controls-reason"
          name="reason"
          required
          minLength={3}
          maxLength={300}
          className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
        />
      </div>

      <Feedback error={state.error} message={state.message} />
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save controls"}
      </Button>
    </form>
  );
}

export function UniversityBrakesForm({
  universityId,
  signupCap,
  dailySignupCap,
  features,
  disabled,
}: {
  universityId: string;
  signupCap: number;
  dailySignupCap: number;
  features: Record<string, boolean>;
  disabled?: boolean;
}) {
  const [state, action, pending] = useActionState(setUniversityBrakesAction, emptyFormState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="universityId" value={universityId} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="signupCap" className="mb-1 block text-small font-semibold text-fg">
            Total signup cap
          </label>
          <input
            id="signupCap"
            name="signupCap"
            type="number"
            min={1}
            max={100000}
            defaultValue={signupCap}
            className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
          />
          <p className="mt-1 text-[0.6875rem] text-fg-subtle">Verified and pending students.</p>
        </div>
        <div>
          <label htmlFor="dailySignupCap" className="mb-1 block text-small font-semibold text-fg">
            Daily signup cap
          </label>
          <input
            id="dailySignupCap"
            name="dailySignupCap"
            type="number"
            min={1}
            max={100000}
            defaultValue={dailySignupCap}
            className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
          />
          <p className="mt-1 text-[0.6875rem] text-fg-subtle">New accounts per UTC day, for invite waves.</p>
        </div>
      </div>
      <fieldset>
        <legend className="mb-2 text-small font-bold text-fg">Campus kill switches</legend>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
          {FEATURE_KEYS.map((key) => (
            <Switch key={key} name={`feature_${key}`} label={FEATURE_LABELS[key]} defaultChecked={features[key] !== false} />
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="brakes-reason" className="mb-1 block text-small font-semibold text-fg">
          Reason (required, audit log)
        </label>
        <input
          id="brakes-reason"
          name="reason"
          required
          minLength={3}
          maxLength={300}
          className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
        />
      </div>
      <Feedback error={state.error} message={state.message} />
      <Button type="submit" disabled={pending || disabled}>
        {pending ? "Saving…" : "Save campus brakes"}
      </Button>
    </form>
  );
}
