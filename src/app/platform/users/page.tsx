import Link from "next/link";
import type { Metadata } from "next";
import type { UserStatus } from "@prisma/client";
import { Search, Users } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { listPlatformUsers } from "@/lib/services/platform-users";
import { Card } from "@/components/ui/display";
import { Badge, UserStatusBadge } from "@/components/admin/status-badge";
import { buttonStyles } from "@/components/ui/button-styles";

export const metadata: Metadata = { title: "People" };

const STATUSES: Array<UserStatus | "ALL"> = [
  "ALL",
  "VERIFIED",
  "ALUMNI",
  "SUSPENDED",
  "PENDING",
  "REJECTED",
  "UNVERIFIED",
  "DELETED_PENDING",
];

export default async function PlatformUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; universityId?: string; page?: string }>;
}) {
  await requirePlatformAdmin();
  const params = await searchParams;
  const status = STATUSES.includes(params.status as UserStatus) ? (params.status as UserStatus) : "ALL";
  const { rows, total, page, pageCount, universities } = await listPlatformUsers({
    q: params.q,
    status,
    universityId: params.universityId,
    page: Number(params.page ?? 1),
  });
  const query = (nextPage: number) => {
    const search = new URLSearchParams();
    if (params.q) search.set("q", params.q);
    if (status !== "ALL") search.set("status", status);
    if (params.universityId) search.set("universityId", params.universityId);
    search.set("page", String(nextPage));
    return `/platform/users?${search.toString()}`;
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-h1 text-fg">People</h1>
          <p className="mt-1 max-w-2xl text-small text-fg-muted">
            Search every campus, review account status and roles, and act within the authority hierarchy. Every change
            needs a reason and is audited.
          </p>
        </div>
        <Badge tone="neutral">
          <Users aria-hidden="true" className="size-3.5" /> {total.toLocaleString()} accounts
        </Badge>
      </header>

      <Card className="p-3">
        <form method="get" className="grid gap-2 sm:grid-cols-[1fr_12rem_12rem_auto]">
          <label className="sr-only" htmlFor="people-q">Search people</label>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <input
              id="people-q"
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Name, username or email"
              className="h-11 w-full rounded-input border border-border bg-surface pl-9 pr-3 text-small"
            />
          </div>
          <select
            name="universityId"
            defaultValue={params.universityId ?? ""}
            aria-label="Filter by university"
            className="h-11 rounded-input border border-border bg-surface px-3 text-small"
          >
            <option value="">All universities</option>
            {universities.map((university) => (
              <option key={university.id} value={university.id}>{university.name}</option>
            ))}
          </select>
          <select
            name="status"
            defaultValue={status}
            aria-label="Filter by status"
            className="h-11 rounded-input border border-border bg-surface px-3 text-small"
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value === "ALL" ? "All statuses" : value.replaceAll("_", " ").toLowerCase()}</option>
            ))}
          </select>
          <button type="submit" className={buttonStyles({ variant: "primary" })}>Search</button>
        </form>
      </Card>

      <Card>
        {rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-small text-fg-muted">No accounts match that search.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((user) => (
              <li key={user.id}>
                <Link href={`/platform/users/${user.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 text-small font-bold text-fg-muted">
                    {user.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={user.photoUrl} alt="" className="size-full object-cover" />
                    ) : user.fullName.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-small font-semibold text-fg">{user.fullName}</span>
                    <span className="block truncate text-[0.75rem] text-fg-subtle">
                      @{user.username} · {user.university.name}
                    </span>
                  </span>
                  <span className="hidden gap-1 sm:flex">
                    {user.roles.slice(0, 2).map((role) => (
                      <Badge key={`${role.role}-${role.universityId ?? "platform"}`} tone={role.role === "PLATFORM_ADMIN" ? "accent" : "neutral"}>
                        {role.role.replaceAll("_", " ").toLowerCase()}
                      </Badge>
                    ))}
                  </span>
                  <UserStatusBadge status={user.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {pageCount > 1 ? (
          <nav aria-label="People pages" className="flex items-center justify-between border-t border-border px-4 py-3 text-small">
            <span className="text-fg-subtle">Page {page} of {pageCount}</span>
            <span className="flex gap-2">
              {page > 1 ? <Link href={query(page - 1)} className="font-semibold text-accent-ink">Previous</Link> : null}
              {page < pageCount ? <Link href={query(page + 1)} className="font-semibold text-accent-ink">Next</Link> : null}
            </span>
          </nav>
        ) : null}
      </Card>
    </div>
  );
}
