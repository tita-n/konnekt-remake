/**
 * Client-side message ordering helpers. A message's identity is
 * `(conversationId, seq)`; two devices can never see the same seq twice, and a
 * pointer is only a hint to fetch after the last seq we actually stored.
 */
import type { MessageView } from "./client-types";

export function messageKey(message: Pick<MessageView, "conversationId" | "seq">): string {
  return `${message.conversationId}:${message.seq}`;
}

/** Merge by conversation + seq, replacing an edited row and never duplicating. */
export function mergeMessagesBySequence(
  previous: MessageView[],
  incoming: MessageView[],
): MessageView[] {
  const map = new Map(previous.map((message) => [messageKey(message), message]));
  for (const message of incoming) map.set(messageKey(message), message);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

/** A pointer is ahead of us by more than one seq, so at least one is missing. */
export function sequenceGapDetected(pointerSeq: number, lastSeq: number): boolean {
  return pointerSeq > lastSeq + 1;
}

export function latestSequence(messages: MessageView[], fallback: number): number {
  return messages.reduce((latest, message) => Math.max(latest, message.seq), fallback);
}
