/**
 * The one messaging authorization decision.
 *
 * Every entry path (profile button, people rows, follower lists, the new
 * message sheet, group creation, group member adds, direct message sends,
 * request acceptance and the API routes) reads this table. The service layer
 * is the only code allowed to write Conversation, ConversationMember and
 * Message rows, and the database repeats the structural half of the rule.
 *
 * No database or framework imports: the unit matrix exercises this module
 * directly, and the integration tests prove the service and triggers agree.
 */

export type WhoCanMessage = "EVERYONE" | "FOLLOWING" | "NOBODY";
export type MemberState = "ACTIVE" | "REQUESTED" | "INVITED" | "DECLINED" | "LEFT" | "REMOVED";
export type ConversationType = "DM" | "GROUP";

export type ConversationOutcome = "ACTIVE" | "REQUESTED" | "INVITED" | "DENIED";

export type DenialReason =
  | "self"
  | "blocked"
  | "sender_inactive"
  | "recipient_inactive"
  | "nobody"
  | "not_followed"
  | "declined"
  | "left"
  | "removed"
  | "not_member";

export interface ConversationAuthorizationInput {
  senderId: string;
  recipientId: string;
  senderStatus: "VERIFIED" | "ALUMNI" | "PENDING" | "REJECTED" | "SUSPENDED" | "DELETED" | "DEACTIVATED";
  recipientStatus: "VERIFIED" | "ALUMNI" | "PENDING" | "REJECTED" | "SUSPENDED" | "DELETED" | "DEACTIVATED";
  recipientWhoCanMessage: WhoCanMessage;
  /** The recipient follows the sender (the only follow that opens an inbox). */
  recipientFollowsSender: boolean;
  /** The sender follows the recipient (used by the group add rule only). */
  senderFollowsRecipient: boolean;
  blockedEitherWay: boolean;
  /** The recipient's existing membership state in the pair's DM, if any. */
  existingRecipientState?: MemberState | null;
  /** The pair's DM already exists, whatever the recipient's state. */
  existingConversation?: boolean;
}

export interface ConversationAuthorization {
  allowed: boolean;
  outcome: ConversationOutcome;
  delivery: "INBOX" | "REQUEST" | null;
  reason: DenialReason | null;
}

export function isActiveAccount(status: ConversationAuthorizationInput["senderStatus"]): boolean {
  return status === "VERIFIED" || status === "ALUMNI";
}

function denied(reason: DenialReason): ConversationAuthorization {
  return { allowed: false, outcome: "DENIED", delivery: null, reason };
}

/**
 * Starting or continuing one direct conversation.
 *
 * - Blocks are symmetric and always win.
 * - Both accounts must be active.
 * - NOBODY closes the conversation, including an existing one. That is what
 *   the setting means; it is not just a first-contact rule.
 * - FOLLOWING requires the recipient to follow the sender.
 * - An existing ACTIVE membership came from a policy decision or an explicit
 *   acceptance, so it continues as INBOX as long as the current policy allows.
 * - Otherwise EVERYONE starts a REQUEST.
 */
export function canStartOrContinueConversation(
  input: ConversationAuthorizationInput,
): ConversationAuthorization {
  if (input.senderId === input.recipientId) return denied("self");
  if (input.blockedEitherWay) return denied("blocked");
  if (!isActiveAccount(input.senderStatus)) return denied("sender_inactive");
  if (!isActiveAccount(input.recipientStatus)) return denied("recipient_inactive");
  if (input.recipientWhoCanMessage === "NOBODY") return denied("nobody");
  if (input.recipientWhoCanMessage === "FOLLOWING" && !input.recipientFollowsSender) {
    return denied("not_followed");
  }

  const existing = input.existingRecipientState ?? null;
  if (existing === "DECLINED") return denied("declined");
  if (existing === "LEFT" || existing === "REMOVED") return denied("left");

  if (existing === "ACTIVE" || input.recipientFollowsSender) {
    return { allowed: true, outcome: "ACTIVE", delivery: "INBOX", reason: null };
  }
  return { allowed: true, outcome: "REQUESTED", delivery: "REQUEST", reason: null };
}

/**
 * Whether a membership state may open a conversation.
 *
 * A direct-message recipient can read a REQUESTED thread (that is the request
 * they must accept, decline or block). An invited group member cannot read
 * group content until they join; the inbox shows the invite preview instead.
 */
export function canOpenConversation(input: {
  memberState: MemberState | null;
  conversationType: ConversationType;
}): boolean {
  if (input.memberState === "ACTIVE") return true;
  return input.conversationType === "DM" && input.memberState === "REQUESTED";
}

/**
 * Whether this member may send. A requested direct-message recipient cannot
 * reply until they accept; the sender of the request can add the opening
 * message while the recipient decides.
 */
export function canSendInConversation(input: {
  memberState: MemberState | null;
  conversationType: ConversationType;
}): boolean {
  return input.memberState === "ACTIVE";
}

/** Group membership: follows either way adds directly, otherwise invite. */
export function groupAddOutcome(input: { followsEitherWay: boolean }): "ADD" | "INVITE" {
  return input.followsEitherWay ? "ADD" : "INVITE";
}
