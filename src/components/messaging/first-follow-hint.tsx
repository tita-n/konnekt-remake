"use client";

import { useEffect, useState } from "react";
import { MessageSquare, X } from "lucide-react";

const STORAGE_KEY = "konnekt:first-follow-hint-dismissed";

/**
 * A one-time, dismissible pointer to the Message button after the student's
 * first follow. It is deliberately local-only: no notification, no server
 * record, and it never appears again once dismissed.
 */
export function FirstFollowHint({ name }: { name: string }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (window.localStorage.getItem(STORAGE_KEY) === "1") return;
    const onFollowed = () => setVisible(true);
    window.addEventListener("konnekt:followed", onFollowed);
    return () => window.removeEventListener("konnekt:followed", onFollowed);
  }, []);

  if (!visible) return null;

  return (
    <div
      className="mt-3 flex items-start gap-2.5 rounded-card border border-accent/40 bg-accent-soft px-3 py-2.5"
      role="status"
    >
      <MessageSquare aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-ink" />
      <p className="min-w-0 flex-1 text-small text-accent-soft-fg">
        You followed {name}. You can start a chat with the Message button above.
      </p>
      <button
        type="button"
        aria-label="Dismiss messaging hint"
        onClick={() => {
          window.localStorage.setItem(STORAGE_KEY, "1");
          setVisible(false);
        }}
        className="flex size-11 shrink-0 items-center justify-center rounded-full text-accent-soft-fg hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
