"use client";

import Link from "next/link";
import { useMessaging } from "./messaging-provider";
import { ConversationRow } from "./inbox-view";

/**
 * The conversation list that turns a thread into a master-detail pane at desktop
 * widths. `src/styles/inbox.css` hides it below the thread container's 42rem, so
 * on a phone and at 1024px in a narrow lane this is not in the document at all
 * (`display: none` is not `visibility: hidden`: it is absent from the accessibility
 * tree, which is what keeps a single set of conversation links — and the tests that
 * select one by name — true on mobile).
 *
 * It reads the conversations the inbox layout already fetched and put in
 * `MessagingProvider`, so opening a thread does not add a request, and the pane is
 * server-rendered rather than filled after hydration.
 */
export function InboxRail({ activeConversationId }: { activeConversationId: string }) {
  const { userId, chats } = useMessaging();

  return (
    <nav aria-label="Conversations" className="sticky top-0">
      <p className="px-4 pb-1 pt-2 text-tiny font-semibold uppercase tracking-wide text-fg-subtle">
        Conversations
      </p>
      {chats.length === 0 ? (
        <p className="px-4 py-3 text-small text-fg-muted">No conversations yet.</p>
      ) : (
        <ul>
          {chats.map((row) => (
            <li key={row.id} className="overflow-hidden">
              <ConversationRow row={row} userId={userId} active={row.id === activeConversationId} />
            </li>
          ))}
        </ul>
      )}
      <Link
        href="/inbox"
        className="-ml-2 mt-1 inline-flex min-h-11 items-center rounded-button px-2 text-small font-semibold text-accent-ink"
      >
        All conversations
      </Link>
    </nav>
  );
}
