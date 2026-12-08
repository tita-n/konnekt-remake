import type { Metadata } from "next";
import Link from "next/link";
import { requireUniversityRole } from "@/lib/auth/guards";
import { tenantDb } from "@/lib/db/tenant";
import { getMessageReportDetail, listMessageReports } from "@/lib/services/message-moderation";
import { MessageReportActionForm } from "@/components/admin/message-report-action-form";
import { Avatar } from "@/components/ui/display";

export const metadata: Metadata = { title: "Message reports" };
export const dynamic = "force-dynamic";

export default async function AdminMessageReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; selected?: string }>;
}) {
  const user = await requireUniversityRole(["UNIVERSITY_ADMIN", "MODERATOR"]);
  const params = await searchParams;
  const status = params.status === "RESOLVED" ? "RESOLVED" : "PENDING";
  const db = tenantDb(user.universityId);
  const [reports, pendingCount, resolvedCount] = await Promise.all([
    listMessageReports(user, status),
    db.messageReport.count({ where: { status: "PENDING" } }),
    db.messageReport.count({ where: { status: "RESOLVED" } }),
  ]);
  const selectedId = params.selected ?? reports[0]?.id;
  const detail = selectedId ? await getMessageReportDetail(user, selectedId) : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
      <div className="space-y-3.5">
        <header>
          <h1 className="font-display text-h1 text-fg">Message reports</h1>
          <p className="mt-1 text-small text-fg-muted">
            Only the reported messages and up to ten messages either side are shown. The rest of the conversation stays private.
          </p>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Report status">
            <Link
              href="/admin/message-reports?status=PENDING"
              aria-current={status === "PENDING" ? "page" : undefined}
              className={`inline-flex h-11 items-center rounded-chip px-4 text-small font-semibold ${
                status === "PENDING" ? "bg-accent text-accent-fg" : "border border-border bg-surface text-fg-muted"
              }`}
            >
              Pending ({pendingCount})
            </Link>
            <Link
              href="/admin/message-reports?status=RESOLVED"
              aria-current={status === "RESOLVED" ? "page" : undefined}
              className={`inline-flex h-11 items-center rounded-chip px-4 text-small font-semibold ${
                status === "RESOLVED" ? "bg-accent text-accent-fg" : "border border-border bg-surface text-fg-muted"
              }`}
            >
              Resolved ({resolvedCount})
            </Link>
          </div>
        </header>

        {reports.length === 0 ? (
          <div className="rounded-card border border-border bg-surface px-5 py-10 text-center">
            <h2 className="text-h3 text-fg">Nothing waiting</h2>
            <p className="mt-1 text-small text-fg-muted">
              {status === "PENDING" ? "No message reports are pending." : "No resolved message reports."}
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {reports.map((report) => {
              const active = report.id === selectedId;
              return (
                <li key={report.id}>
                  <Link
                    href={`/admin/message-reports?status=${status}&selected=${report.id}`}
                    aria-current={active ? "true" : undefined}
                    className={`block rounded-card border bg-surface p-3.5 ${active ? "border-accent ring-1 ring-accent/25" : "border-border"}`}
                  >
                    <div className="flex items-start gap-2.5">
                      <Avatar name={report.authorName} seed={report.authorUsername} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-small font-semibold text-fg">{report.authorName}</p>
                        <p className="truncate text-tiny text-fg-muted">
                          {report.conversationName} · {report.reasonLabel}
                        </p>
                        <p className="mt-1 line-clamp-2 text-small text-fg">{report.excerpt}</p>
                        <p className="mt-1 text-tiny text-fg-subtle">
                          {report.messageCount} message{report.messageCount === 1 ? "" : "s"} ·{" "}
                          {new Date(report.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="min-w-0">
        {!detail ? (
          <div className="rounded-card border border-border bg-surface p-8 text-center">
            <p className="font-display text-h3 text-fg">Select a report</p>
            <p className="mt-1 text-small text-fg-muted">Choose a report to see the reported messages and context.</p>
          </div>
        ) : (
          <div className="space-y-4 rounded-card border border-border bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-h2 font-bold text-fg">{detail.conversationName}</h2>
                <p className="mt-1 text-small text-fg-muted">
                  {detail.reasonLabel} · reported by {detail.reporterName} · {new Date(detail.createdAt).toLocaleString()}
                </p>
              </div>
              <span className="rounded-chip border border-border bg-surface-2 px-3 py-1 text-tiny font-semibold text-fg-muted">
                {detail.status}
              </span>
            </div>

            {detail.details ? (
              <p className="rounded-card border border-border bg-surface-2 p-3 text-small text-fg">{detail.details}</p>
            ) : null}

            <div>
              <h3 className="text-small font-bold text-fg">Conversation context</h3>
              <p className="mt-1 text-tiny text-fg-subtle">Highlighted rows are the reported messages.</p>
              <ol className="mt-2 space-y-1.5">
                {detail.messages.map((message) => (
                  <li
                    key={message.id}
                    className={`rounded-button border px-3 py-2 ${
                      message.reported ? "border-accent bg-accent-soft" : "border-border bg-surface"
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-tiny font-semibold text-fg">
                        {message.senderName}
                        {/* The reported row is highlighted with `bg-accent-soft`, so
                            this inherits the soft-surface text colour rather than the
                            accent fill (2.4:1 on that background in dark mode). */}
                        {message.reported ? <span className="ml-2 text-accent-soft-fg">Reported</span> : null}
                      </p>
                      <p className="text-tiny text-fg-subtle">
                        {new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                    <p className={`mt-0.5 whitespace-pre-wrap text-small ${message.deleted ? "italic text-fg-muted" : "text-fg"}`}>
                      {message.body}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            {detail.activity.length > 0 ? (
              <div>
                <h3 className="text-small font-bold text-fg">Previous actions</h3>
                <ul className="mt-1 space-y-1 text-tiny text-fg-muted">
                  {detail.activity.map((row) => (
                    <li key={row.id}>
                      {row.action} by {row.moderatorName} · {new Date(row.createdAt).toLocaleDateString()}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {detail.status === "PENDING" ? <MessageReportActionForm reportId={detail.id} /> : null}
          </div>
        )}
      </div>
    </div>
  );
}
