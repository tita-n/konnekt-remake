/** Wire shapes returned by the messaging APIs. Safe to import in the browser. */
export type MemberRole = "OWNER" | "ADMIN" | "MEMBER";
export type MemberState = "ACTIVE" | "REQUESTED" | "INVITED" | "DECLINED" | "LEFT" | "REMOVED";

export interface MessageView {
  id: string;
  conversationId: string;
  seq: number;
  sender: { id: string; username: string; fullName: string; photoUrl: string | null };
  kind: "TEXT" | "IMAGE" | "SYSTEM";
  body: string | null;
  mediaUrl: string | null;
  replyTo: { id: string; seq: number; senderId: string; kind: string; body: string | null } | null;
  clientMessageId: string;
  createdAt: string;
  editedAt: string | null;
  deletedForAll: boolean;
  reactions: Array<{ emoji: string; count: number; mine: boolean }>;
}

export interface MemberView {
  userId: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  role: MemberRole;
  state: MemberState;
  lastReadSeq: number;
}

export interface ConversationHeader {
  id: string;
  type: "DM" | "GROUP";
  name: string;
  photoUrl: string | null;
  members: MemberView[];
  lastSeq: number;
  lastMessageAt: string | null;
  viewer: {
    role: MemberRole;
    state: MemberState;
    lastReadSeq: number;
    mutedUntil: string | null;
    archivedAt: string | null;
    pinnedAt: string | null;
  };
  unread: number;
}

export interface ConversationSummary extends ConversationHeader {
  snippet: string;
  snippetKind: "TEXT" | "IMAGE" | "SYSTEM" | "NONE";
  snippetSenderId: string | null;
  canMessage: boolean;
}

export interface ConversationPage {
  header: ConversationHeader;
  messages: MessageView[];
  nextCursor: number | null;
  hasMore: boolean;
}

export interface InboxSync {
  version: string;
  chats: ConversationSummary[];
  requests: ConversationSummary[];
  unread: number;
}

export interface MessageAccessView {
  canMessage: boolean;
  delivery: "INBOX" | "REQUEST" | null;
  reason: "blocked" | "nobody" | "not_followed" | "inactive" | "self" | null;
  /** One-line label for the Message control, or the disabled explanation. */
  label: string;
}

export interface MessageSuggestion {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
}

export interface MessageSuggestions {
  recent: MessageSuggestion[];
  following: MessageSuggestion[];
}

export interface MessageOutboxView extends MessageView {
  pending: "sending" | "failed";
  outboxId: string;
  error?: string;
}

export function canSend(header: ConversationHeader): boolean {
  return header.viewer.state === "ACTIVE";
}
