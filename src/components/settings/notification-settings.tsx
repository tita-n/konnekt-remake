"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Bell, Smartphone } from "lucide-react";
import type { PreferenceShape } from "@/lib/notifications/catalog";
import { CATEGORY_DESCRIPTIONS, CATEGORY_LABELS } from "@/lib/notifications/catalog";
import { emptyFormState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/auth-shell";
import { enablePush, pushAvailability, type PushAvailability } from "@/lib/push/client";
import {
  sendTestNotificationAction,
  updateNotificationSettingsAction,
} from "@/app/(shell)/settings/notifications/actions";

const TOGGLES: Array<{ field: keyof PreferenceShape; category: keyof typeof CATEGORY_LABELS }> = [
  { field: "repliesMentions", category: "REPLIES_MENTIONS" },
  { field: "newFollowers", category: "NEW_FOLLOWERS" },
  { field: "messages", category: "MESSAGES" },
  { field: "eventReminders", category: "EVENT_REMINDERS" },
  { field: "community", category: "COMMUNITY" },
  { field: "announcements", category: "ANNOUNCEMENTS" },
  { field: "audiencePosts", category: "AUDIENCE_POSTS" },
];

function minutesToTime(value: number): string {
  const hours = Math.floor(value / 60);
  const mins = value % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export function NotificationSettings({
  preferences,
  push,
  timeZone,
}: {
  preferences: PreferenceShape;
  push: { configured: boolean; devices: number; publicKey: string | null };
  timeZone: string;
}) {
  const [state, action, pending] = useActionState(updateNotificationSettingsAction, emptyFormState);
  const [availability, setAvailability] = useState<PushAvailability | null>(null);
  const [pushBusy, startPush] = useTransition();
  const [pushError, setPushError] = useState<string | null>(null);
  const [devices, setDevices] = useState(push.devices);
  const [testMessage, setTestMessage] = useState<string | null>(null);

  useEffect(() => {
    setAvailability(pushAvailability());
  }, []);

  const enable = () => {
    if (!push.publicKey) {
      setPushError("Push isn't configured on this deployment yet.");
      return;
    }
    startPush(async () => {
      const result = await enablePush(push.publicKey!);
      if (result.ok) {
        setDevices((count) => Math.max(1, count));
        setPushError(null);
      } else {
        setPushError(result.error);
      }
    });
  };

  return (
    <div className="space-y-5">
      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-h3 text-fg">Push on this device</h2>
        <p className="mt-1 text-small text-fg-muted">
          Push is optional. In-app notifications always arrive while you are signed in, even when push is off.
        </p>
        <div className="mt-3 flex items-start gap-3 rounded-button border border-border bg-surface-2/60 p-3">
          <Smartphone aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent-ink" />
          <div className="min-w-0 flex-1">
            {!push.configured ? (
              <p className="text-small text-fg-muted">Push isn&apos;t configured on this deployment yet. In-app only.</p>
            ) : availability?.state === "ios-needs-install" ? (
              <div>
                <p className="text-small font-semibold text-fg">Add Konnekt to your Home Screen</p>
                <p className="mt-1 text-small text-fg-muted">{availability.reason}</p>
              </div>
            ) : availability?.state === "denied" ? (
              <p className="text-small text-fg-muted">{availability.reason}</p>
            ) : availability?.state === "unsupported" ? (
              <p className="text-small text-fg-muted">{availability.reason}</p>
            ) : (
              <>
                <p className="text-small font-semibold text-fg">
                  {devices > 0 ? `Push is on for ${devices} ${devices === 1 ? "device" : "devices"}` : "Push is off"}
                </p>
                <p className="mt-1 text-small text-fg-muted">
                  We ask only when you choose to turn it on. You can turn it off here or in your browser settings.
                </p>
              </>
            )}
            {push.configured && availability?.state !== "ios-needs-install" && availability?.state !== "denied" && availability?.state !== "unsupported" ? (
              <Button className="mt-3" size="sm" loading={pushBusy} onClick={enable} leftIcon={<Bell aria-hidden="true" className="size-4" />}>
                {devices > 0 ? "Add this device" : "Enable push"}
              </Button>
            ) : null}
            {pushError ? (
              <p role="alert" className="mt-2 text-small text-danger">
                {pushError}
              </p>
            ) : null}
          </div>
        </div>
        {push.configured ? (
          <div className="mt-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                startPush(async () => {
                  const result = await sendTestNotificationAction();
                  setTestMessage(result.error ?? result.message ?? null);
                });
              }}
            >
              Send me a test notification
            </Button>
            <p className="mt-1 text-tiny text-fg-subtle">Up to five test pushes a day.</p>
            {testMessage ? (
              <p role="status" className="mt-1 text-small text-fg-muted">
                {testMessage}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <form action={action} className="space-y-5">
        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">What you get</h2>
          <p className="mt-1 text-small text-fg-muted">
            Moderation and account notices always arrive. Critical campus announcements cannot be turned off either.
          </p>
          <ul className="mt-3 divide-y divide-border">
            {TOGGLES.map((item) => (
              <li key={item.field} className="flex items-start justify-between gap-3 py-3">
                <label htmlFor={`category-${item.field}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block text-[0.9375rem] font-semibold text-fg">{CATEGORY_LABELS[item.category]}</span>
                  <span className="mt-0.5 block text-small text-fg-muted">{CATEGORY_DESCRIPTIONS[item.category]}</span>
                </label>
                <input
                  id={`category-${item.field}`}
                  name={`category:${item.category}`}
                  type="checkbox"
                  defaultChecked={preferences[item.field] === true}
                  className="mt-1 size-5 shrink-0 accent-[var(--accent)]"
                />
              </li>
            ))}
            <li className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-semibold text-fg">Moderation and account</span>
                <span className="mt-0.5 block text-small text-fg-muted">{CATEGORY_DESCRIPTIONS.MODERATION_ACCOUNT}</span>
              </div>
              <span className="mt-1 shrink-0 rounded-chip bg-surface-2 px-2 py-0.5 text-tiny font-semibold text-fg-muted">
                Always on
              </span>
            </li>
          </ul>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Audience post pushes</h2>
          <p className="mt-1 text-small text-fg-muted">
            Audience posts always appear in the Notification Center, grouped into one item. Push is off by default; you can
            turn it on for one scope at a time. At most one push per scope every 30 minutes.
          </p>
          <label className="mt-3 flex min-h-11 items-center justify-between gap-3 rounded-button border border-border px-3 text-small font-semibold text-fg">
            Push new posts in my level
            <input
              name="pushLevel"
              type="checkbox"
              defaultChecked={preferences.pushLevel}
              className="size-5 accent-[var(--accent)]"
            />
          </label>
          <label className="mt-2 flex min-h-11 items-center justify-between gap-3 rounded-button border border-border px-3 text-small font-semibold text-fg">
            Push new posts in my department
            <input
              name="pushDepartment"
              type="checkbox"
              defaultChecked={preferences.pushDepartment}
              className="size-5 accent-[var(--accent)]"
            />
          </label>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Quiet hours</h2>
          <p className="mt-1 text-small text-fg-muted">
            Pushes are held and delivered as one summary afterwards. Moderation, messages and replies still arrive.
          </p>
          <label className="mt-3 flex min-h-11 items-center justify-between gap-3 rounded-button border border-border px-3 text-small font-semibold text-fg">
            Hold pushes during quiet hours
            <input
              name="quietHoursEnabled"
              type="checkbox"
              defaultChecked={preferences.quietHoursEnabled}
              className="size-5 accent-[var(--accent)]"
            />
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="text-small text-fg-muted">
              From
              <input
                type="time"
                name="quietHoursStart"
                defaultValue={minutesToTime(preferences.quietHoursStart)}
                className="mt-1 min-h-11 w-full rounded-button border border-border bg-surface px-3 text-fg"
              />
            </label>
            <label className="text-small text-fg-muted">
              To
              <input
                type="time"
                name="quietHoursEnd"
                defaultValue={minutesToTime(preferences.quietHoursEnd)}
                className="mt-1 min-h-11 w-full rounded-button border border-border bg-surface px-3 text-fg"
              />
            </label>
          </div>
          <input type="hidden" name="timeZone" value={timeZone} />
          <p className="mt-2 text-tiny text-fg-subtle">Times use {timeZone.replace(/_/g, " ")}.</p>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Show previews</h2>
          <p className="mt-1 text-small text-fg-muted">
            When this is off, pushes say only who and what kind, never the message, post or event text. Turning it on can
            show a short preview on your lock screen.
          </p>
          <label className="mt-3 flex min-h-11 items-center justify-between gap-3 rounded-button border border-border px-3 text-small font-semibold text-fg">
            Show message and post previews in push
            <input
              name="showPreviews"
              type="checkbox"
              defaultChecked={preferences.showPreviews}
              className="size-5 accent-[var(--accent)]"
            />
          </label>
        </section>

        <FormMessage error={state.error} message={state.ok ? state.message : null} />
        <Button type="submit" loading={pending} loadingLabel="Saving…">
          Save notification settings
        </Button>
      </form>
    </div>
  );
}
