"use client";

import { useState } from "react";
import { Flag, MoreHorizontal, Pencil, Reply, Trash2 } from "lucide-react";
import { Avatar } from "@/components/ui/display";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/overlays";
import { TextArea } from "@/components/ui/form-controls";
import { apiDelete, apiPatch, apiPost } from "@/lib/posts/client";
import { REPORT_REASON_LABELS, REPORT_REASONS } from "@/lib/domain/moderation";
import type { MessageView } from "@/lib/messaging/client-types";
import { RichText } from "@/components/pulse/rich-text";

const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function MessageBubble({
  message,
  meId,
  onReply,
  onEdit,
  onChanged,
  ownGroup,
  canDeleteForAll,
}: {
  message: MessageView;
  meId: string;
  onReply: (message: MessageView) => void;
  onEdit: (message: MessageView) => void;
  onChanged: () => void;
  ownGroup: boolean;
  canDeleteForAll: boolean;
}) {
  const [actions, setActions] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<string>("SPAM");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = message.sender.id === meId;
  const canEdit =
    own &&
    message.kind === "TEXT" &&
    !message.deletedForAll &&
    Date.now() - new Date(message.createdAt).getTime() < 60 * 60 * 1000;

  const react = async (emoji: string) => {
    try {
      await apiPost(`/api/messages/${message.id}/reactions`, { emoji });
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't react.");
    }
  };

  const remove = async (scope: "me" | "all") => {
    setBusy(true);
    setError(null);
    try {
      await apiDelete(`/api/messages/${message.id}?scope=${scope}`);
      setActions(false);
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't delete that.");
    } finally {
      setBusy(false);
    }
  };

  const report = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiPost("/api/message-reports", {
        conversationId: message.conversationId,
        messageIds: [message.id],
        reason,
        details,
      });
      setReporting(false);
      setDetails("");
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't send that report.");
    } finally {
      setBusy(false);
    }
  };

  if (message.kind === "SYSTEM") {
    return (
      <div className="flex justify-center px-4 py-2">
        <p className="rounded-full bg-surface-2 px-3 py-1 text-tiny text-fg-muted">{message.body}</p>
      </div>
    );
  }

  return (
    <div data-testid="message-row" className={`group flex gap-2 px-3 py-1 ${own ? "flex-row-reverse" : ""}`}>
      {!own ? (
        <Avatar
          name={message.sender.fullName}
          seed={message.sender.username}
          src={message.sender.photoUrl}
          size="xs"
          className="mt-5"
        />
      ) : null}
      <div className={`message-bubble flex min-w-0 max-w-[86%] flex-col ${own ? "items-end" : "items-start"}`}>
        {!own && ownGroup ? (
          <p className="mb-0.5 px-1 text-tiny font-semibold text-fg-muted">
            {message.sender.fullName} <span className="font-normal">@{message.sender.username}</span>
          </p>
        ) : null}
        <div className="flex items-end gap-1">
          {own ? (
            <IconButton label="Message actions" onClick={() => setActions(true)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100">
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </IconButton>
          ) : null}
          <div
            className={`min-w-0 rounded-2xl px-3.5 py-2 text-body ${
              own ? "rounded-br-md bg-accent text-accent-fg" : "rounded-bl-md border border-border bg-surface text-fg"
            }`}
          >
            {message.replyTo ? (
              <p className={`mb-1 border-l-2 pl-2 text-tiny ${own ? "border-accent-fg/50 text-accent-fg/80" : "border-border-strong text-fg-muted"}`}>
                {message.replyTo.body ? message.replyTo.body.slice(0, 120) : "Photo"}
              </p>
            ) : null}
            {message.deletedForAll ? (
              <p className={`italic ${own ? "text-accent-fg/80" : "text-fg-muted"}`}>{message.body}</p>
            ) : message.kind === "IMAGE" && message.mediaUrl ? (
              <a href={message.mediaUrl} target="_blank" rel="noreferrer" className="block">
                {/* Membership-checked private media; no shared cache. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={message.mediaUrl}
                  alt={`Photo from ${message.sender.fullName}`}
                  className="max-h-80 w-auto max-w-full rounded-lg object-cover"
                  loading="lazy"
                />
              </a>
            ) : (
              <RichText
                body={message.body ?? ""}
                className={`whitespace-pre-wrap break-words ${own ? "[&_a]:text-accent-fg" : ""}`}
              />
            )}
            <p className={`mt-1 flex items-center gap-1 text-tiny ${own ? "justify-end text-accent-fg/70" : "text-fg-subtle"}`}>
              {time(message.createdAt)}
              {message.editedAt ? <span>· edited</span> : null}
            </p>
          </div>
          {!own ? (
            <IconButton label="Message actions" onClick={() => setActions(true)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100">
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </IconButton>
          ) : null}
        </div>

        {message.reactions.length > 0 ? (
          <div className={`mt-1 flex flex-wrap gap-1 ${own ? "justify-end" : ""}`}>
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                onClick={() => void react(reaction.emoji)}
                aria-label={`${reaction.mine ? "Remove" : "Add"} ${reaction.emoji} reaction`}
                className={`flex min-h-11 items-center gap-1 rounded-full border px-3 text-tiny ${
                  /* `--accent-soft-fg` is the readable text colour for the soft
                     accent surface (light: indigo ink, dark: light lavender).
                     `text-accent` is a brand *fill*: 2.4:1 on soft in dark mode. */
                  reaction.mine ? "border-accent bg-accent-soft text-accent-soft-fg" : "border-border bg-surface text-fg-muted"
                }`}
              >
                <span aria-hidden="true">{reaction.emoji}</span>
                {reaction.count}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <Dialog
        open={actions}
        onClose={() => {
          setActions(false);
          setError(null);
        }}
        title="Message"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap gap-1 pb-2">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => void react(emoji)}
                aria-label={`React ${emoji}`}
                className="flex size-11 items-center justify-center rounded-full text-xl hover:bg-surface-2"
              >
                {emoji}
              </button>
            ))}
          </div>
          <Button variant="ghost" fullWidth leftIcon={<Reply className="size-4" />} onClick={() => { onReply(message); setActions(false); }}>
            Reply
          </Button>
          {canEdit ? (
            <Button variant="ghost" fullWidth leftIcon={<Pencil className="size-4" />} onClick={() => { onEdit(message); setActions(false); }}>
              Edit
            </Button>
          ) : null}
          <Button
            variant="ghost"
            fullWidth
            leftIcon={<Flag className="size-4" />}
            onClick={() => {
              setActions(false);
              setReporting(true);
            }}
          >
            Report
          </Button>
          <Button
            variant="ghost"
            fullWidth
            leftIcon={<Trash2 className="size-4" />}
            onClick={() => void remove("me")}
            loading={busy}
          >
            Delete for me
          </Button>
          {(own || canDeleteForAll) && !message.deletedForAll ? (
            <Button
              variant="ghost"
              fullWidth
              className="text-danger"
              leftIcon={<Trash2 className="size-4" />}
              onClick={() => void remove("all")}
              loading={busy}
            >
              Delete for everyone
            </Button>
          ) : null}
          {error ? <p className="text-small text-danger">{error}</p> : null}
        </div>
      </Dialog>

      <Dialog
        open={reporting}
        onClose={() => setReporting(false)}
        title="Report message"
        description="Your university moderators see this message only, never the rest of the conversation."
        footer={
          <Button onClick={() => void report()} loading={busy}>
            Send report
          </Button>
        }
      >
        <div className="space-y-3">
          <fieldset className="space-y-1">
            <legend className="text-small font-semibold text-fg">Reason</legend>
            {REPORT_REASONS.map((value) => (
              <label key={value} className="flex min-h-11 items-center gap-3 rounded-button px-2 text-small text-fg hover:bg-surface-2">
                <input
                  type="radio"
                  name="message-report-reason"
                  value={value}
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  className="size-4 accent-[var(--accent)]"
                />
                {REPORT_REASON_LABELS[value]}
              </label>
            ))}
          </fieldset>
          <TextArea label="Anything else (optional)" value={details} maxLength={500} onChange={(event) => setDetails(event.target.value)} />
          {error ? <p className="text-small text-danger">{error}</p> : null}
        </div>
      </Dialog>
    </div>
  );
}
