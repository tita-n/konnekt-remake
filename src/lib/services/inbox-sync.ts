import "server-only";
import { createHash } from "node:crypto";
import type { SocialViewer } from "@/lib/services/social";
import { listConversations, type ConversationSummary } from "./messaging";

export interface InboxSync {
  version: string;
  chats: ConversationSummary[];
  requests: ConversationSummary[];
  unread: number;
}

function versionFor(chats: ConversationSummary[], requests: ConversationSummary[]): string {
  const signature = [...chats, ...requests].map((row) => [
    row.id,
    row.lastSeq,
    row.lastMessageAt,
    row.unread,
    row.snippet,
    row.viewer.state,
    row.viewer.lastReadSeq,
    row.viewer.mutedUntil,
    row.viewer.pinnedAt,
    row.viewer.archivedAt,
    row.name,
    row.photoUrl,
  ]);
  return createHash("sha256").update(JSON.stringify(signature)).digest("hex").slice(0, 24);
}

/**
 * One polling round trip: both inboxes plus a fingerprint. A client that sends
 * the fingerprint back gets a 304 with no body, so idle polls are tiny (two
 * queries, no serialisation of the lists).
 */
export async function getInboxSync(viewer: SocialViewer, cursor?: string | null): Promise<InboxSync | null> {
  const [chats, requests] = await Promise.all([
    listConversations(viewer, "chats"),
    listConversations(viewer, "requests"),
  ]);
  const version = versionFor(chats, requests);
  if (cursor && cursor === version) return null;
  return {
    version,
    chats,
    requests,
    unread: chats.reduce((total, row) => total + row.unread, 0),
  };
}
