import { describe, expect, it } from "vitest";
import {
  latestSequence,
  mergeMessagesBySequence,
  messageKey,
  sequenceGapDetected,
} from "@/lib/messaging/sync";
import type { MessageView } from "@/lib/messaging/client-types";

function message(seq: number, body: string): MessageView {
  return {
    id: `m-${seq}`,
    conversationId: "c-1",
    seq,
    sender: { id: "u-1", username: "ada", fullName: "Ada", photoUrl: null },
    kind: "TEXT",
    body,
    mediaUrl: null,
    replyTo: null,
    clientMessageId: `client-${seq}`,
    createdAt: "2026-12-07T10:00:00.000Z",
    editedAt: null,
    deletedForAll: false,
    reactions: [],
  };
}

describe("message sequence sync", () => {
  it("keys messages by conversation and seq", () => {
    expect(messageKey(message(7, "hello"))).toBe("c-1:7");
  });

  it("deduplicates an afterSeq overlap and keeps the newer row", () => {
    const merged = mergeMessagesBySequence(
      [message(1, "one"), message(2, "old")],
      [message(2, "edited"), message(3, "three")],
    );
    expect(merged.map((row) => row.seq)).toEqual([1, 2, 3]);
    expect(merged.find((row) => row.seq === 2)?.body).toBe("edited");
  });

  it("detects a pointer more than one seq ahead", () => {
    expect(sequenceGapDetected(8, 7)).toBe(false);
    expect(sequenceGapDetected(9, 7)).toBe(true);
    expect(sequenceGapDetected(7, 7)).toBe(false);
  });

  it("reports the latest stored sequence", () => {
    expect(latestSequence([message(2, "two"), message(9, "nine")], 0)).toBe(9);
    expect(latestSequence([], 4)).toBe(4);
  });
});
