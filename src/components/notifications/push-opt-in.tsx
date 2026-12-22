"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Bell } from "lucide-react";
import { BottomSheet } from "@/components/ui/overlays";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/posts/client";
import { enablePush, pushAvailability, type PushAvailability } from "@/lib/push/client";

const DISMISSED_KEY = "konnekt:push-optin-dismissed";

/**
 * Never asks on first load. It waits for a meaningful action (a follow, an
 * RSVP or the first message) and then explains what push is before the browser
 * prompt appears.
 */
export function PushOptIn({ configured = false }: { configured?: boolean }) {
  const [open, setOpen] = useState(false);
  const [availability, setAvailability] = useState<PushAvailability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const consider = useCallback(() => {
    if (!configured) return;
    if (window.localStorage.getItem(DISMISSED_KEY) === "1") return;
    const state = pushAvailability();
    if (state.state === "unsupported" || state.state === "denied" || state.state === "ready") return;
    setAvailability(state);
    setOpen(true);
  }, [configured]);

  useEffect(() => {
    if (!configured) return;
    const events = ["konnekt:followed", "konnekt:rsvp", "konnekt:message-sent"];
    for (const name of events) window.addEventListener(name, consider);
    return () => {
      for (const name of events) window.removeEventListener(name, consider);
    };
  }, [consider, configured]);

  const dismiss = () => {
    window.localStorage.setItem(DISMISSED_KEY, "1");
    setOpen(false);
  };

  const turnOn = () => {
    start(async () => {
      try {
        const { data } = await apiGet<{ configured: boolean; publicKey: string | null }>("/api/notifications/push");
        if (!data.configured || !data.publicKey) {
          setError("Push isn't configured on this deployment yet.");
          return;
        }
        const result = await enablePush(data.publicKey);
        if (result.ok) setOpen(false);
        else setError(result.error);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Couldn't turn on push.");
      }
    });
  };

  if (!configured) return null;

  return (
    <BottomSheet
      open={open}
      onClose={() => setOpen(false)}
      title={availability?.state === "ios-needs-install" ? "Push needs the Home Screen" : "Get notified when it matters"}
      description={
        availability?.state === "ios-needs-install"
          ? availability.reason
          : "We can send a quiet push for replies, messages, event reminders and notices. You choose the types in Settings, and turn it off here or in your browser any time."
      }
    >
      <div className="space-y-3 pb-2">
        <ul className="space-y-2 text-small text-fg-muted">
          <li>Only a type, a short title and a link are sent. Message text stays hidden unless you turn on previews.</li>
          <li>Quiet hours hold non-urgent pushes until morning.</li>
          <li>In-app notifications keep working whether push is on or off.</li>
        </ul>
        {error ? (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        ) : null}
        {availability?.state === "ios-needs-install" ? (
          <Button fullWidth onClick={() => setOpen(false)}>
            Got it
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button
              fullWidth
              loading={busy}
              onClick={turnOn}
              leftIcon={<Bell aria-hidden="true" className="size-4" />}
            >
              Turn on push
            </Button>
            <Button fullWidth variant="secondary" onClick={dismiss}>
              Not now
            </Button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
