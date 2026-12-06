/**
 * Pointer-only realtime events. The wire contract deliberately has no field
 * that could carry message text, a name, an image URL or any other private
 * content. Clients react by fetching the authenticated API.
 */
export const POINTER_TYPES = ["message", "read", "request", "conversation"] as const;
export type PointerType = (typeof POINTER_TYPES)[number];

export const POINTER_HINTS = ["m", "r", "s"] as const;
export type PointerHint = (typeof POINTER_HINTS)[number];

export interface PointerEvent {
  type: PointerType;
  conversationId: string;
  seq: number;
  sentAt: string;
  /** Short, non-reversible, sender-agnostic. Never content. */
  hint: PointerHint;
}

export interface RealtimeToken {
  token: string;
  expiresAt: number;
}

export interface RealtimeGateway {
  readonly mode: "ably" | "polling";
  /** Channel naming is shared by both implementations. */
  channelFor(userId: string): string;
  /** Server-side publish. Returns false when the transport refused. */
  publishPointer(userId: string, event: PointerEvent): Promise<boolean>;
  /** Short-lived subscribe-only token, or null when unavailable. */
  issueToken(userId: string): Promise<RealtimeToken | null>;
}

export function inboxChannel(userId: string): string {
  return `inbox:${userId}`;
}

/** Runtime guard for anything that reaches the wire. */
export function safePointer(event: PointerEvent): PointerEvent {
  return {
    type: POINTER_TYPES.includes(event.type) ? event.type : "message",
    conversationId: String(event.conversationId).slice(0, 64),
    seq: Number.isFinite(event.seq) ? Math.max(0, Math.floor(event.seq)) : 0,
    sentAt: Number.isNaN(Date.parse(event.sentAt)) ? new Date().toISOString() : new Date(event.sentAt).toISOString(),
    hint: POINTER_HINTS.includes(event.hint) ? event.hint : "m",
  };
}
