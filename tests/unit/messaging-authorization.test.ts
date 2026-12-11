import { describe, expect, it } from "vitest";
import {
  canOpenConversation,
  canSendInConversation,
  canStartOrContinueConversation,
  type ConversationAuthorizationInput,
  type WhoCanMessage,
} from "@/lib/domain/messaging-authorization";

type Relationship = "none" | "sender_follows" | "recipient_follows" | "mutual";
type ExistingState = null | "ACTIVE" | "REQUESTED" | "DECLINED" | "INVITED" | "LEFT" | "REMOVED";
type Status = "VERIFIED" | "ALUMNI" | "SUSPENDED" | "DELETED" | "PENDING";

const RELATIONSHIPS: Relationship[] = ["none", "sender_follows", "recipient_follows", "mutual"];
const PRIVACY: WhoCanMessage[] = ["EVERYONE", "FOLLOWING", "NOBODY"];
const STATES: ExistingState[] = [null, "ACTIVE", "REQUESTED", "DECLINED", "INVITED", "LEFT", "REMOVED"];
const RECIPIENT_STATUSES: Status[] = ["VERIFIED", "ALUMNI", "SUSPENDED", "DELETED", "PENDING"];

interface Case extends ConversationAuthorizationInput {
  label: string;
  expected: "ACTIVE" | "REQUESTED" | "DENIED";
}

/**
 * The expected column is written independently of the implementation: it is
 * the Phase 4 rule plus the continuation rule the fix pack adds.
 */
function expected(
  input: Pick<
    ConversationAuthorizationInput,
    | "senderStatus"
    | "recipientStatus"
    | "recipientWhoCanMessage"
    | "recipientFollowsSender"
    | "blockedEitherWay"
    | "existingRecipientState"
  >,
): Case["expected"] {
  if (input.blockedEitherWay) return "DENIED";
  if (input.senderStatus !== "VERIFIED" && input.senderStatus !== "ALUMNI") return "DENIED";
  if (input.recipientStatus !== "VERIFIED" && input.recipientStatus !== "ALUMNI") return "DENIED";
  if (input.recipientWhoCanMessage === "NOBODY") return "DENIED";
  if (input.recipientWhoCanMessage === "FOLLOWING" && !input.recipientFollowsSender) return "DENIED";
  if (input.existingRecipientState === "DECLINED") return "DENIED";
  if (input.existingRecipientState === "LEFT" || input.existingRecipientState === "REMOVED") return "DENIED";
  if (input.existingRecipientState === "ACTIVE" || input.recipientFollowsSender) return "ACTIVE";
  return "REQUESTED";
}

function caseFor(input: {
  relationship: Relationship;
  privacy: WhoCanMessage;
  existing: ExistingState;
  recipientStatus: Status;
  blocked?: boolean;
  senderStatus?: Status;
}): Case {
  const senderFollowsRecipient = input.relationship === "sender_follows" || input.relationship === "mutual";
  const recipientFollowsSender = input.relationship === "recipient_follows" || input.relationship === "mutual";
  const base = {
    senderId: "sender",
    recipientId: "recipient",
    senderStatus: input.senderStatus ?? "VERIFIED",
    recipientStatus: input.recipientStatus,
    recipientWhoCanMessage: input.privacy,
    recipientFollowsSender,
    senderFollowsRecipient,
    blockedEitherWay: Boolean(input.blocked),
    existingRecipientState: input.existing,
  } satisfies ConversationAuthorizationInput;
  return {
    ...base,
    label: `${input.relationship}/${input.privacy}/existing=${input.existing}/recipient=${input.recipientStatus}${input.blocked ? "/blocked" : ""}${input.senderStatus ? `/sender=${input.senderStatus}` : ""}`,
    expected: expected(base),
  };
}

const matrix: Case[] = [];
for (const relationship of RELATIONSHIPS) {
  for (const privacy of PRIVACY) {
    for (const existing of STATES) {
      for (const recipientStatus of RECIPIENT_STATUSES) {
        matrix.push(caseFor({ relationship, privacy, existing, recipientStatus }));
      }
      matrix.push(caseFor({ relationship, privacy, existing, recipientStatus: "VERIFIED", blocked: true }));
    }
  }
}
for (const privacy of PRIVACY) {
  matrix.push(caseFor({ relationship: "none", privacy, existing: null, recipientStatus: "VERIFIED", senderStatus: "SUSPENDED" }));
}

describe("the direct-message authorization matrix", () => {
  it("is exhaustive enough to cover every relationship, privacy, existing state and account status", () => {
    expect(matrix.length).toBe(
      RELATIONSHIPS.length * PRIVACY.length * (STATES.length * RECIPIENT_STATUSES.length + STATES.length) + PRIVACY.length,
    );
  });

  it.each(matrix)("$label → $expected", (input) => {
    const decision = canStartOrContinueConversation(input);
    expect(decision.outcome).toBe(input.expected);
    expect(decision.allowed).toBe(input.expected !== "DENIED");
    if (input.expected === "ACTIVE") expect(decision.delivery).toBe("INBOX");
    if (input.expected === "REQUESTED") expect(decision.delivery).toBe("REQUEST");
    if (input.expected === "DENIED") expect(decision.delivery).toBeNull();
  });

  it("never allows self-messaging", () => {
    const decision = canStartOrContinueConversation({
      senderId: "same",
      recipientId: "same",
      senderStatus: "VERIFIED",
      recipientStatus: "VERIFIED",
      recipientWhoCanMessage: "EVERYONE",
      recipientFollowsSender: true,
      senderFollowsRecipient: true,
      blockedEitherWay: false,
    });
    expect(decision).toMatchObject({ allowed: false, outcome: "DENIED", reason: "self" });
  });

  it("closes an existing conversation when the recipient switches to Nobody", () => {
    const decision = canStartOrContinueConversation({
      senderId: "a",
      recipientId: "b",
      senderStatus: "VERIFIED",
      recipientStatus: "VERIFIED",
      recipientWhoCanMessage: "NOBODY",
      recipientFollowsSender: true,
      senderFollowsRecipient: true,
      blockedEitherWay: false,
      existingRecipientState: "ACTIVE",
      existingConversation: true,
    });
    expect(decision).toMatchObject({ allowed: false, outcome: "DENIED", reason: "nobody" });
  });
});

describe("conversation open and send permission", () => {
  it("lets a request recipient read the request but not reply until accepting", () => {
    expect(canOpenConversation({ memberState: "REQUESTED", conversationType: "DM" })).toBe(true);
    expect(canSendInConversation({ memberState: "REQUESTED", conversationType: "DM" })).toBe(false);
  });

  it("keeps an invited group member out of the conversation", () => {
    expect(canOpenConversation({ memberState: "INVITED", conversationType: "GROUP" })).toBe(false);
    expect(canSendInConversation({ memberState: "INVITED", conversationType: "GROUP" })).toBe(false);
  });

  it("never opens a declined, left or removed membership", () => {
    for (const memberState of ["DECLINED", "LEFT", "REMOVED", null] as const) {
      expect(canOpenConversation({ memberState, conversationType: "DM" })).toBe(false);
      expect(canSendInConversation({ memberState, conversationType: "GROUP" })).toBe(false);
    }
  });
});
