import "server-only";
import type { SessionUser } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { assertModerator } from "./moderation";
import { writeAudit } from "@/lib/audit";
import { REPORT_REASON_LABELS } from "@/lib/domain/moderation";

const CONTEXT = 10;

export interface MessageReportQueueItem {
  id: string;
  reason: string;
  reasonLabel: string;
  status: "PENDING" | "RESOLVED";
  createdAt: string;
  conversationName: string;
  conversationType: "DM" | "GROUP";
  excerpt: string;
  authorName: string;
  authorUsername: string;
  messageCount: number;
}

export interface MessageReportDetail extends MessageReportQueueItem {
  details: string | null;
  reporterName: string;
  conversationId: string;
  messages: Array<{
    id: string;
    seq: number;
    senderName: string;
    senderUsername: string;
    body: string;
    kind: string;
    createdAt: string;
    reported: boolean;
    deleted: boolean;
  }>;
  activity: Array<{ id: string; action: string; reason: string; createdAt: string; moderatorName: string }>;
}

function conversationLabel(row: { type: "DM" | "GROUP"; name: string | null; members: Array<{ user: { fullName: string } }> }) {
  if (row.name) return row.name;
  return row.members.map((member) => member.user.fullName).join(", ") || "Direct message";
}

export async function listMessageReports(
  user: SessionUser,
  status: "PENDING" | "RESOLVED" = "PENDING",
): Promise<MessageReportQueueItem[]> {
  assertModerator(user);
  const db = tenantDb(user.universityId);
  const rows = await db.messageReport.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      reason: true,
      status: true,
      createdAt: true,
      messageIds: true,
      conversation: {
        select: {
          type: true,
          name: true,
          members: { where: { state: "ACTIVE" }, take: 6, select: { user: { select: { fullName: true } } } },
        },
      },
    },
  });
  const ids = [...new Set(rows.flatMap((row) => row.messageIds))];
  const messages = ids.length
    ? await db.message.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          body: true,
          deletedForAll: true,
          sender: { select: { fullName: true, username: true } },
        },
      })
    : [];
  const byId = new Map(messages.map((message) => [message.id, message]));
  return rows.map((row) => {
    const first = row.messageIds.map((id) => byId.get(id)).find(Boolean);
    return {
      id: row.id,
      reason: row.reason,
      reasonLabel: REPORT_REASON_LABELS[row.reason],
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      conversationName: conversationLabel(row.conversation),
      conversationType: row.conversation.type,
      excerpt: first?.deletedForAll ? "Message deleted" : (first?.body ?? "Message unavailable").slice(0, 140),
      authorName: first?.sender.fullName ?? "Unknown",
      authorUsername: first?.sender.username ?? "unknown",
      messageCount: row.messageIds.length,
    };
  });
}

export async function getMessageReportDetail(user: SessionUser, reportId: string): Promise<MessageReportDetail | null> {
  assertModerator(user);
  const db = tenantDb(user.universityId);
  const report = await db.messageReport.findFirst({
    where: { id: reportId },
    select: {
      id: true,
      reason: true,
      status: true,
      createdAt: true,
      details: true,
      messageIds: true,
      conversationId: true,
      reporter: { select: { fullName: true } },
      conversation: {
        select: {
          type: true,
          name: true,
          members: { where: { state: "ACTIVE" }, take: 6, select: { user: { select: { fullName: true } } } },
        },
      },
    },
  });
  if (!report) return null;

  const reported = await db.message.findMany({
    where: { id: { in: report.messageIds }, conversationId: report.conversationId },
    orderBy: { seq: "asc" },
    select: {
      id: true,
      seq: true,
      body: true,
      kind: true,
      createdAt: true,
      deletedForAll: true,
      sender: { select: { fullName: true, username: true } },
    },
  });
  const seqs = reported.map((message) => message.seq);
  const min = seqs.length ? Math.min(...seqs) - CONTEXT : 0;
  const max = seqs.length ? Math.max(...seqs) + CONTEXT : 0;
  const context = seqs.length
    ? await db.message.findMany({
        where: { conversationId: report.conversationId, seq: { gte: Math.max(0, min), lte: max } },
        orderBy: { seq: "asc" },
        take: CONTEXT * 2 + report.messageIds.length,
        select: {
          id: true,
          seq: true,
          body: true,
          kind: true,
          createdAt: true,
          deletedForAll: true,
          sender: { select: { fullName: true, username: true } },
        },
      })
    : [];
  const reportSet = new Set(report.messageIds);
  const activity = await db.moderationAction.findMany({
    where: { targetType: "MESSAGE", targetId: { in: report.messageIds } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, action: true, reason: true, createdAt: true, moderator: { select: { fullName: true } } },
  });
  const first = reported[0];

  return {
    id: report.id,
    reason: report.reason,
    reasonLabel: REPORT_REASON_LABELS[report.reason],
    status: report.status,
    createdAt: report.createdAt.toISOString(),
    details: report.details,
    conversationId: report.conversationId,
    conversationName: conversationLabel(report.conversation),
    conversationType: report.conversation.type,
    excerpt: first ? (first.deletedForAll ? "Message deleted" : first.body ?? "Photo") : "Message unavailable",
    authorName: first?.sender.fullName ?? "Unknown",
    authorUsername: first?.sender.username ?? "unknown",
    messageCount: report.messageIds.length,
    reporterName: report.reporter.fullName,
    messages: context.map((message) => ({
      id: message.id,
      seq: message.seq,
      senderName: message.sender.fullName,
      senderUsername: message.sender.username,
      body: message.deletedForAll ? "Message deleted" : message.kind === "IMAGE" ? "Photo" : (message.body ?? ""),
      kind: message.kind,
      createdAt: message.createdAt.toISOString(),
      reported: reportSet.has(message.id),
      deleted: message.deletedForAll,
    })),
    activity: activity.map((row) => ({
      id: row.id,
      action: row.action,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      moderatorName: row.moderator.fullName,
    })),
  };
}

/**
 * Only keep/remove. Removing erases the reported messages for everyone and
 * records one moderation action per message; the surrounding context is never
 * copied into audit metadata.
 */
export async function moderateMessageReport(
  user: SessionUser,
  input: { reportId: string; decision: "REMOVE" | "KEEP"; reason: string },
): Promise<void> {
  assertModerator(user);
  const reason = input.reason.trim();
  if (reason.length < 8) throw new Error("Give a clear reason (at least 8 characters).");
  if (reason.length > 500) throw new Error("Keep the reason under 500 characters.");
  const db = tenantDb(user.universityId);
  const report = await db.messageReport.findFirst({
    where: { id: input.reportId, status: "PENDING" },
    select: { id: true, messageIds: true, conversationId: true },
  });
  if (!report) throw new Error("That report is no longer pending.");

  const messages = report.messageIds.length
    ? await db.message.findMany({
        where: { id: { in: report.messageIds }, conversationId: report.conversationId },
        select: { id: true },
      })
    : [];

  if (input.decision === "REMOVE") {
    for (const message of messages) {
      await db.message.update({
        where: { id: message.id },
        data: { deletedForAll: true, deletedAt: new Date(), body: null, mediaPublicId: null },
      });
      await db.moderationAction.create({
        data: {
          universityId: user.universityId,
          moderatorId: user.id,
          targetType: "MESSAGE",
          targetId: message.id,
          action: "REMOVE",
          reason,
        },
      });
    }
  } else if (messages[0]) {
    await db.moderationAction.create({
      data: {
        universityId: user.universityId,
        moderatorId: user.id,
        targetType: "MESSAGE",
        targetId: messages[0].id,
        action: "KEEP",
        reason,
      },
    });
  }

  await db.messageReport.update({
    where: { id: report.id },
    data: { status: "RESOLVED", resolvedById: user.id, resolvedAt: new Date() },
  });
  await writeAudit({
    actorId: user.id,
    universityId: user.universityId,
    action: "moderation.message_report_resolved",
    targetType: "MessageReport",
    targetId: report.id,
    metadata: { decision: input.decision, messageCount: messages.length },
  }).catch(() => undefined);
}
