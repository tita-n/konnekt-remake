"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Camera, Check, Search, ShieldCheck, UserMinus, UserPlus } from "lucide-react";
import { Avatar } from "@/components/ui/display";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog } from "@/components/ui/overlays";
import { TextField } from "@/components/ui/form-controls";
import { apiDelete, apiPatch, apiPost, csrfToken } from "@/lib/posts/client";
import type { ConversationHeader, MemberView } from "@/lib/messaging/client-types";

interface Person {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
}

export function ConversationInfo({
  conversationId,
  initialHeader,
  initialMembers,
  meId,
}: {
  conversationId: string;
  initialHeader: ConversationHeader;
  initialMembers: MemberView[];
  meId: string;
}) {
  const router = useRouter();
  const [header, setHeader] = useState(initialHeader);
  const [members, setMembers] = useState(initialMembers);
  const [name, setName] = useState(initialHeader.name);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: "leave" | "remove" | "transfer" | "block"; member?: MemberView }>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const isOwner = header.viewer.role === "OWNER";
  const isAdmin = isOwner || header.viewer.role === "ADMIN";
  const other = members.find((member) => member.userId !== meId) ?? null;

  const reload = async () => {
    const [conversation, memberList] = await Promise.all([
      fetch(`/api/conversations/${conversationId}`, { headers: { Accept: "application/json" } }),
      fetch(`/api/conversations/${conversationId}/members`, { headers: { Accept: "application/json" } }),
    ]);
    if (conversation.ok) {
      const page = (await conversation.json()) as { header: ConversationHeader };
      setHeader(page.header);
      setName(page.header.name);
    }
    if (memberList.ok) {
      const data = (await memberList.json()) as { members: MemberView[] };
      setMembers(data.members);
    }
    router.refresh();
  };

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't do that.");
    } finally {
      setBusy(null);
    }
  };

  const search = async (value: string) => {
    setQuery(value);
    if (value.trim().length < 2) {
      setPeople([]);
      return;
    }
    const response = await fetch(`/api/people/search?q=${encodeURIComponent(value.trim())}`, {
      headers: { Accept: "application/json" },
    });
    const data = (await response.json().catch(() => ({}))) as { people?: Person[] };
    setPeople((data.people ?? []).filter((person) => !members.some((member) => member.userId === person.id)));
  };

  const initials = (member: MemberView) => member.fullName;

  return (
    <div className="px-1 pb-8 pt-2">
      <header className="flex items-center justify-between px-3 pb-3 pt-4">
        {/* 44px hit box without moving the text (`-ml-2` cancels the padding),
            and the ink variant of the accent: this is a link on the page
            background, where `text-accent` measured 3.0:1 in dark mode. */}
        <Link
          href={`/inbox/${conversationId}`}
          className="-ml-2 inline-flex min-h-11 items-center rounded-button px-2 text-small font-semibold text-accent-ink"
        >
          Back to conversation
        </Link>
      </header>

      <section className="rounded-card border border-border bg-surface p-4">
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar
              name={header.name}
              seed={header.type === "GROUP" ? header.id : other?.username ?? header.id}
              src={header.type === "GROUP" ? header.photoUrl : other?.photoUrl ?? null}
              size="xl"
            />
            {header.type === "GROUP" && isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  aria-label="Change group photo"
                  className="absolute -bottom-1 -right-1 flex size-11 items-center justify-center rounded-full border border-border bg-surface text-fg shadow-floating"
                >
                  <Camera aria-hidden="true" className="size-4" />
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  aria-label="Upload group photo"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    void run("photo", async () => {
                      const form = new FormData();
                      form.append("file", file);
                      const response = await fetch(`/api/conversations/${conversationId}/photo`, {
                        method: "POST",
                        headers: { "x-konnekt-csrf": csrfToken() },
                        body: form,
                      });
                      if (!response.ok) {
                        const data = (await response.json().catch(() => ({}))) as { error?: string };
                        throw new Error(data.error ?? "Couldn't update the photo.");
                      }
                    });
                  }}
                />
              </>
            ) : null}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-h2 font-bold text-fg">{header.name}</h1>
            <p className="mt-0.5 text-small text-fg-muted">
              {header.type === "GROUP" ? `${members.filter((member) => member.state === "ACTIVE").length} members` : `@${other?.username ?? ""}`}
            </p>
            {header.type === "DM" && other ? (
              <Link
                href={`/profile/${other.username}`}
                className="-ml-2 mt-1 inline-flex min-h-11 items-center rounded-button px-2 text-small font-semibold text-accent-ink"
              >
                View profile
              </Link>
            ) : null}
          </div>
        </div>

        {header.type === "GROUP" && isAdmin ? (
          <div className="mt-4 flex gap-2">
            <TextField label="Group name" hideLabel value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
            <Button
              variant="secondary"
              loading={busy === "name"}
              disabled={name.trim().length < 2 || name.trim() === header.name}
              onClick={() => void run("name", () => apiPatch(`/api/conversations/${conversationId}`, { name: name.trim() }))}
            >
              Rename
            </Button>
          </div>
        ) : null}
      </section>

      <section className="mt-3 rounded-card border border-border bg-surface p-4">
        <h2 className="text-h3 text-fg">Notifications</h2>
        <p className="mt-1 text-small text-fg-muted">Mute, pin or archive only changes your view.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={busy === "mute"}
            onClick={() => void run("mute", () => apiPatch(`/api/conversations/${conversationId}`, { muteHours: 8 }))}
          >
            {header.viewer.mutedUntil ? "Muted · mute 8h again" : "Mute 8 hours"}
          </Button>
          {header.viewer.mutedUntil ? (
            <Button size="sm" variant="ghost" onClick={() => void run("unmute", () => apiPatch(`/api/conversations/${conversationId}`, { muteHours: 0 }))}>
              Unmute
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            loading={busy === "pin"}
            onClick={() => void run("pin", () => apiPatch(`/api/conversations/${conversationId}`, { pinned: !header.viewer.pinnedAt }))}
          >
            {header.viewer.pinnedAt ? "Unpin" : "Pin to top"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={busy === "archive"}
            onClick={() => void run("archive", () => apiPatch(`/api/conversations/${conversationId}`, { archived: !header.viewer.archivedAt }))}
          >
            {header.viewer.archivedAt ? "Unarchive" : "Archive"}
          </Button>
        </div>
      </section>

      {header.type === "GROUP" ? (
        <section className="mt-3 rounded-card border border-border bg-surface">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <h2 className="text-h3 text-fg">Members</h2>
            {isAdmin ? (
              <Button size="sm" leftIcon={<UserPlus aria-hidden="true" className="size-4" />} onClick={() => setAddOpen(true)}>
                Add
              </Button>
            ) : null}
          </div>
          <ul>
            {members.map((member) => (
              // `flex-wrap` + `basis-40`: an owner sees three controls per row
            // (Admin, Make owner, Remove). Alongside a 40px avatar that is more than
            // a 360px row has, and the text column — the only flexible child — was
            // squeezed down to a 7px visible sliver of a 50px label, which the audit
            // scored as clipped text with nothing exposing it. Letting the cluster
            // drop to a second line gives the name the whole row back on phones and
            // keeps a single line wherever there is room. A JSX child comment cannot
            // go here: `member => ( … )` is an element expression, not a children
            // list, so braces are a syntax error and these are JS comments.
            <li
              key={member.userId}
              className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-4 py-2"
            >
                <Avatar name={initials(member)} seed={member.username} src={member.photoUrl} size="sm" />
                <div className="min-w-0 basis-40 flex-1">
                  {/* The name truncates inside a fixed-height row, which the audit
                      scored as text hidden with nothing exposing it. `title` is the
                      same string the row paints, so the visible copy is unchanged. */}
                  <p
                    className="truncate text-small font-semibold text-fg"
                    title={`${member.fullName}${member.userId === meId ? " (you)" : ""}`}
                  >
                    {member.fullName}
                    {member.userId === meId ? " (you)" : ""}
                  </p>
                  <p
                    className="truncate text-tiny text-fg-muted"
                    title={`@${member.username} · ${
                      member.role === "OWNER" ? "Owner" : member.role === "ADMIN" ? "Admin" : member.state === "INVITED" ? "Invited" : "Member"
                    }`}
                  >
                    @{member.username} · {member.role === "OWNER" ? "Owner" : member.role === "ADMIN" ? "Admin" : member.state === "INVITED" ? "Invited" : "Member"}
                  </p>
                </div>
                {isAdmin && member.userId !== meId && member.role !== "OWNER" ? (
                  // `gap-2` and `items-center`: the cluster measured 4px between
                  // targets, under the 8px the spacing rule asks for. A JSX child
                  // comment cannot sit here — this is an element expression, not a
                  // children list — so it is a JS comment on the consequent.
                  <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                    {isOwner && member.role === "MEMBER" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="px-2"
                        leftIcon={<ShieldCheck aria-hidden="true" className="size-4" />}
                        loading={busy === `admin-${member.userId}`}
                        onClick={() => void run(`admin-${member.userId}`, () => apiPost(`/api/conversations/${conversationId}/members`, { action: "admin", userId: member.userId, admin: true }))}
                      >
                        Admin
                      </Button>
                    ) : null}
                    {isOwner ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="px-2 text-accent-ink"
                        loading={busy === `transfer-${member.userId}`}
                        onClick={() => setConfirm({ kind: "transfer", member })}
                      >
                        Make owner
                      </Button>
                    ) : null}
                    {/* `IconButton` rather than a `px-2` ghost Button with only an
                        icon: the icon-only Button measured 40x44 because `Button`'s
                        size floor is a height floor, and a text button's horizontal
                        padding is what makes it 44 wide. Same accessible name. */}
                    <IconButton
                      label={`Remove ${member.fullName}`}
                      className="text-danger"
                      onClick={() => setConfirm({ kind: "remove", member })}
                    >
                      <UserMinus aria-hidden="true" className="size-4" />
                    </IconButton>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {error ? <p className="mt-3 px-4 text-small text-danger">{error}</p> : null}

      <div className="mt-4 px-3">
        {header.type === "GROUP" ? (
          <Button variant="destructive" fullWidth onClick={() => setConfirm({ kind: "leave" })}>
            Leave group
          </Button>
        ) : other ? (
          <Button
            variant="destructive"
            fullWidth
            loading={busy === "block"}
            onClick={() => setConfirm({ kind: "block", member: other })}
          >
            Block {other.fullName}
          </Button>
        ) : null}
        <p className="mt-2 text-center text-tiny text-fg-subtle">
          {header.type === "GROUP"
            ? isOwner
              ? "Transfer ownership before you can leave."
              : "You can rejoin only through a new invite."
            : "Blocking hides this chat from both inboxes until you unblock."}
        </p>
      </div>

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Add members" description="Follows are added directly; everyone else gets an invite." footer={
        <Button
          disabled={selected.length === 0}
          loading={busy === "add"}
          onClick={() =>
            void run("add", async () => {
              await apiPost(`/api/conversations/${conversationId}/members`, { usernames: selected });
              setAddOpen(false);
              setSelected([]);
              setQuery("");
              setPeople([]);
            })
          }
        >
          Add {selected.length || ""}
        </Button>
      }>
        <TextField
          label="Search students"
          value={query}
          onChange={(event) => void search(event.target.value)}
          placeholder="Name or username"
          leading={<Search aria-hidden="true" className="size-4" />}
        />
        <div className="mt-2 max-h-64 overflow-y-auto">
          {people.map((person) => {
            const checked = selected.includes(person.username);
            return (
              <button
                key={person.id}
                type="button"
                aria-pressed={checked}
                onClick={() =>
                  setSelected((current) => (checked ? current.filter((item) => item !== person.username) : [...current, person.username]))
                }
                className="flex min-h-14 w-full items-center gap-3 rounded-button px-1 py-2 text-left hover:bg-surface-2"
              >
                <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-semibold text-fg" title={person.fullName}>{person.fullName}</span>
                  <span className="block truncate text-tiny text-fg-muted" title={`@${person.username}`}>@{person.username}</span>
                </span>
                {/* `text-accent-ink`: the tick is a non-text control and needs 3:1
                    against the dialog surface, which the raw accent fill misses
                    (2.8:1) in dark mode. */}
                {checked ? <Check aria-hidden="true" className="size-4 text-accent-ink" /> : null}
              </button>
            );
          })}
        </div>
      </Dialog>

      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm?.kind === "leave"
            ? "Leave this group?"
            : confirm?.kind === "remove"
              ? `Remove ${confirm.member?.fullName}?`
              : confirm?.kind === "transfer"
                ? `Make ${confirm.member?.fullName} the owner?`
                : `Block ${confirm?.member?.fullName ?? "this student"}?`
        }
        description={
          confirm?.kind === "leave"
            ? "You will stop receiving messages from this group."
            : confirm?.kind === "remove"
              ? "They lose access to future messages immediately."
              : confirm?.kind === "transfer"
                ? "You become an admin and can no longer remove the new owner."
                : "The chat disappears from both inboxes until you unblock them in Settings."
        }
        destructive={confirm?.kind !== "transfer"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant={confirm?.kind === "transfer" ? "primary" : "destructive"}
              loading={busy === "confirm"}
              onClick={() => {
                const current = confirm;
                setConfirm(null);
                if (!current) return;
                if (current.kind === "leave") {
                  void run("confirm", async () => {
                    await apiPost(`/api/conversations/${conversationId}/leave`);
                    router.push("/inbox");
                  });
                } else if (current.kind === "remove" && current.member) {
                  void run("confirm", () => apiDelete(`/api/conversations/${conversationId}/members?userId=${current.member!.userId}`));
                } else if (current.kind === "transfer" && current.member) {
                  void run("confirm", () => apiPost(`/api/conversations/${conversationId}/members`, { action: "transfer", userId: current.member!.userId }));
                } else if (current.kind === "block" && current.member) {
                  void run("block", async () => {
                    await apiPost("/api/relationships", { username: current.member!.username, action: "block" });
                    router.push("/inbox");
                  });
                }
              }}
            >
              {confirm?.kind === "transfer" ? "Transfer ownership" : "Confirm"}
            </Button>
          </>
        }
      >
        <p className="text-small text-fg-muted">This action cannot be undone from here.</p>
      </Dialog>
    </div>
  );
}
