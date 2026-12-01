import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { getPlatformUserDetail } from "@/lib/services/platform-users";
import { Card } from "@/components/ui/display";
import { Badge, UserStatusBadge } from "@/components/admin/status-badge";
import { PlatformUserActions } from "@/components/platform/user-actions";

export const metadata: Metadata = { title: "Account" };

function date(value: Date | null | undefined) {
  return value ? new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(value) : "—";
}

function metadataValue(value: unknown, key: string) {
  if (!value || typeof value !== "object" || !(key in value)) return null;
  const found = (value as Record<string, unknown>)[key];
  return found === null || found === undefined || found === "" ? null : String(found);
}

export default async function PlatformUserPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requirePlatformAdmin();
  const { id } = await params;
  const detail = await getPlatformUserDetail(admin.id, id);
  if (!detail) notFound();
  const { target, university } = detail;

  return (
    <div className="space-y-5">
      <Link href="/platform/users" className="inline-flex items-center gap-1.5 text-small font-semibold text-fg-muted hover:text-fg">
        <ArrowLeft aria-hidden="true" className="size-4" /> People
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-h3 font-bold text-fg-muted">
            {target.fullName.slice(0, 1)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-h1 text-fg">{target.fullName}</h1>
            <p className="truncate text-small text-fg-muted">@{target.username} · {target.email}</p>
            <p className="text-[0.75rem] text-fg-subtle">{university?.name ?? "Unknown university"}</p>
          </div>
        </div>
        <UserStatusBadge status={target.status} />
      </header>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="text-h3 text-fg">Account</h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-small">
              <div><dt className="text-fg-subtle">University</dt><dd className="font-semibold text-fg">{university?.name ?? "—"}</dd></div>
              <div><dt className="text-fg-subtle">Status</dt><dd className="font-semibold text-fg">{target.status.replaceAll("_", " ").toLowerCase()}</dd></div>
              <div><dt className="text-fg-subtle">Suspension ends</dt><dd className="font-semibold text-fg">{date(target.suspendedUntil)}</dd></div>
              <div><dt className="text-fg-subtle">Account id</dt><dd className="truncate font-mono text-[0.75rem] text-fg-muted">{target.id}</dd></div>
            </dl>
          </Card>

          <Card className="p-4">
            <h2 className="text-h3 text-fg">Roles</h2>
            {target.roles.length === 0 ? (
              <p className="mt-2 text-small text-fg-muted">No staff roles.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {target.roles.map((role) => (
                  <li key={role.id} className="flex items-center justify-between gap-3 rounded-input bg-surface-2 px-3 py-2">
                    <Badge tone={role.role === "PLATFORM_ADMIN" ? "accent" : "neutral"}>{role.role.replaceAll("_", " ").toLowerCase()}</Badge>
                    <span className="text-[0.75rem] text-fg-subtle">{role.universityId ? "University scope" : "Platform scope"}</span>
                  </li>
                ))}
              </ul>
            )}
            {detail.lastPlatformAdmin ? (
              <p className="mt-3 flex items-start gap-2 rounded-input border border-warning/30 bg-warning-soft px-3 py-2 text-small text-fg">
                <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                This is the last active platform admin. Suspension and demotion are blocked by the database guard.
              </p>
            ) : null}
          </Card>

          <Card className="p-4">
            <h2 className="text-h3 text-fg">Suspension and appeal history</h2>
            {detail.suspensionHistory.length === 0 && detail.appeals.length === 0 ? (
              <p className="mt-2 text-small text-fg-muted">No account decisions recorded.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {detail.appeals.map((appeal, index) => (
                  <li key={`appeal-${index}`} className="rounded-input border border-warning/30 bg-warning-soft px-3 py-2 text-small">
                    <p className="font-semibold text-fg">Appeal · {date(appeal.createdAt)}</p>
                    <p className="mt-1 text-fg-muted">{metadataValue(appeal.metadata, "message") ?? "No message stored."}</p>
                  </li>
                ))}
                {detail.suspensionHistory.map((entry, index) => (
                  <li key={`history-${index}`} className="rounded-input bg-surface-2 px-3 py-2 text-small">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-fg">{entry.action.replaceAll(".", " ").replaceAll("_", " ")}</span>
                      <span className="text-[0.75rem] text-fg-subtle">{date(entry.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-[0.75rem] text-fg-muted">
                      {metadataValue(entry.metadata, "reason") ?? "No reason stored."}
                      {entry.actor?.fullName ? ` · ${entry.actor.fullName}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <PlatformUserActions
          userId={target.id}
          status={target.status}
          canSuspend={detail.canSuspend}
          canReinstate={detail.canReinstate}
          canManageRoles={detail.canManageRoles}
          grantableRoles={detail.grantableRoles}
          roles={target.roles.map((role) => ({ id: role.id, role: role.role }))}
        />
      </div>
    </div>
  );
}
