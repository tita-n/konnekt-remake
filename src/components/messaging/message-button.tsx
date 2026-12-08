"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Send } from "lucide-react";
import { apiPost } from "@/lib/posts/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/providers/toast-provider";

async function openConversation(username: string): Promise<string> {
  const result = await apiPost<{ conversationId: string }>("/api/conversations", { username });
  return result.conversationId;
}

/**
 * The profile Message control. `canMessage` and `label` come from the same
 * server decision `findOrCreateDm` enforces, so a closed setting or a block is
 * explained instead of silently hiding the button.
 */
export function MessageButton({
  username,
  fullName,
  canMessage,
  delivery,
  label,
  fullWidth = false,
}: {
  username: string;
  fullName: string;
  canMessage: boolean;
  delivery: "INBOX" | "REQUEST" | null;
  label: string;
  fullWidth?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function start() {
    if (!canMessage || busy) return;
    setBusy(true);
    try {
      const conversationId = await openConversation(username);
      router.push(`/inbox/${conversationId}`);
    } catch (error) {
      toast({
        title: "Couldn't start that conversation",
        description: error instanceof Error ? error.message : undefined,
        variant: "error",
      });
      setBusy(false);
    }
  }

  if (!canMessage) {
    return (
      <div className={fullWidth ? "w-full" : undefined}>
        <Button
          type="button"
          variant="secondary"
          fullWidth={fullWidth}
          disabled
          aria-label={`Message ${fullName} — ${label}`}
          leftIcon={<MessageSquare aria-hidden="true" className="size-4" />}
        >
          Message
        </Button>
        <p className="mt-1.5 text-tiny text-fg-muted" role="note">
          {label}
        </p>
      </div>
    );
  }

  return (
    <Button
      type="button"
      variant="secondary"
      fullWidth={fullWidth}
      loading={busy}
      onClick={() => void start()}
      aria-label={delivery === "REQUEST" ? `Send message request to ${fullName}` : `Message ${fullName}`}
      leftIcon={
        delivery === "REQUEST" ? (
          <Send aria-hidden="true" className="size-4" />
        ) : (
          <MessageSquare aria-hidden="true" className="size-4" />
        )
      }
    >
      {delivery === "REQUEST" ? "Send request" : "Message"}
    </Button>
  );
}

/**
 * A compact Message action for people rows. It is always tappable; if the
 * recipient has closed messaging the server's reason is shown in a toast.
 */
export function MessageIconButton({ username, fullName }: { username: string; fullName: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function start() {
    if (busy) return;
    setBusy(true);
    try {
      const conversationId = await openConversation(username);
      router.push(`/inbox/${conversationId}`);
    } catch (error) {
      toast({
        title: "Couldn't start that conversation",
        description: error instanceof Error ? error.message : undefined,
        variant: "error",
      });
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void start()}
      disabled={busy}
      aria-label={`Message ${fullName}`}
      className="flex size-11 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60"
    >
      <MessageSquare aria-hidden="true" className="size-4" />
    </button>
  );
}
