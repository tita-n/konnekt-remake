"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Search, SquarePen, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/overlays";
import { TextField } from "@/components/ui/form-controls";
import { Avatar } from "@/components/ui/display";
import { SegmentedControl } from "@/components/ui/navigation";
import { apiPost } from "@/lib/posts/client";
import type { MessageSuggestion, MessageSuggestions } from "@/lib/messaging/client-types";
import { useMessaging } from "./messaging-provider";

interface Person {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
  departmentName: string | null;
}

export function StartConversationButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const { refresh } = useMessaging();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"DM" | "GROUP">("DM");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [suggestions, setSuggestions] = useState<MessageSuggestions>({ recent: [], following: [] });
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    void fetch("/api/conversations/suggestions", { headers: { Accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : { recent: [], following: [] }))
      .then((data: MessageSuggestions) => setSuggestions(data))
      .catch(() => setSuggestions({ recent: [], following: [] }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (query.trim().length < 2) {
      setPeople([]);
      return;
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void fetch(`/api/people/search?q=${encodeURIComponent(query.trim())}`, {
        headers: { Accept: "application/json" },
      })
        .then((response) => (response.ok ? response.json() : { people: [] }))
        .then((data: { people?: Person[] }) => setPeople(data.people ?? []))
        .catch(() => setPeople([]));
    }, 280);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [open, query]);

  const reset = () => {
    setQuery("");
    setPeople([]);
    setSelected([]);
    setName("");
    setError(null);
    setBusy(false);
  };

  const selectSuggestion = (person: MessageSuggestion) => {
    if (mode === "GROUP") {
      setSelected((current) => (current.includes(person.username) ? current : [...current, person.username]));
      return;
    }
    void start(person.username);
  };

  const start = async (username: string) => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiPost<{ conversationId: string }>("/api/conversations", { username });
      setOpen(false);
      reset();
      await refresh();
      router.push(`/inbox/${result.conversationId}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't start that conversation.");
      setBusy(false);
    }
  };

  const createGroup = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await apiPost<{ conversationId: string }>("/api/conversations", {
        type: "GROUP",
        name,
        memberUsernames: selected,
      });
      setOpen(false);
      reset();
      await refresh();
      router.push(`/inbox/${result.conversationId}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't create that group.");
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size={compact ? "sm" : "md"}
        leftIcon={<SquarePen aria-hidden="true" className="size-4" />}
        onClick={() => setOpen(true)}
        aria-label="New message"
      >
        {compact ? "New" : "New message"}
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title="New message"
        description="Only verified students at your university can be reached here."
        footer={
          mode === "GROUP" ? (
            <Button onClick={() => void createGroup()} loading={busy} disabled={selected.length === 0 || name.trim().length < 2}>
              Create group
            </Button>
          ) : null
        }
      >
        <SegmentedControl
          label="Conversation type"
          value={mode}
          onChange={(value) => {
            setMode(value);
            setSelected([]);
            setError(null);
          }}
          options={[
            { value: "DM", label: "Direct message" },
            { value: "GROUP", label: "Create group" },
          ]}
        />

        {query.trim().length < 2 ? (
          <div className="mt-3 space-y-3">
            {suggestions.recent.length > 0 ? (
              <SuggestionGroup
                label="Recent"
                people={suggestions.recent}
                mode={mode}
                selected={selected}
                onSelect={selectSuggestion}
              />
            ) : null}
            {suggestions.following.length > 0 ? (
              <SuggestionGroup
                label="People you follow"
                people={suggestions.following}
                mode={mode}
                selected={selected}
                onSelect={selectSuggestion}
              />
            ) : null}
            {suggestions.recent.length === 0 && suggestions.following.length === 0 ? (
              <p className="px-1 text-small text-fg-muted">
                Search by name or username to find a classmate.
              </p>
            ) : null}
          </div>
        ) : null}

        {mode === "GROUP" ? (
          <div className="mt-3">
            <TextField
              label="Group name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              placeholder="e.g. 300L Software Engineering"
            />
            {selected.length > 0 ? (
              <p className="mt-2 text-tiny text-fg-muted">{selected.length} selected (up to 49 classmates)</p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-3">
          <TextField
            label="Search students"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name or username"
            autoComplete="off"
            leading={<Search aria-hidden="true" className="size-4" />}
          />
        </div>

        <div className="mt-2 max-h-72 overflow-y-auto" aria-live="polite">
          {people.length === 0 && query.trim().length >= 2 ? (
            <p className="px-1 py-4 text-small text-fg-muted">No discoverable student matches that.</p>
          ) : null}
          {people.map((person) => {
            const checked = selected.includes(person.username);
            return (
              <div key={person.id} className="flex min-h-14 items-center gap-3 rounded-button px-1 py-2">
                <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-small font-semibold text-fg">{person.fullName}</p>
                  <p className="truncate text-tiny text-fg-muted">@{person.username}</p>
                </div>
                {mode === "DM" ? (
                  <Button size="sm" variant="secondary" loading={busy} onClick={() => void start(person.username)}>
                    Message
                  </Button>
                ) : (
                  <button
                    type="button"
                    aria-pressed={checked}
                    aria-label={`${checked ? "Remove" : "Add"} ${person.fullName}`}
                    onClick={() =>
                      setSelected((current) =>
                        current.includes(person.username)
                          ? current.filter((item) => item !== person.username)
                          : [...current, person.username],
                      )
                    }
                    className="flex size-11 items-center justify-center rounded-full border border-border text-fg-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-fg"
                  >
                    {checked ? <Check aria-hidden="true" className="size-4" /> : <span aria-hidden="true">+</span>}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {error ? <p className="mt-3 text-small text-danger">{error}</p> : null}
      </Dialog>
    </>
  );
}

function SuggestionGroup({
  label,
  people,
  mode,
  selected,
  onSelect,
}: {
  label: string;
  people: MessageSuggestion[];
  mode: "DM" | "GROUP";
  selected: string[];
  onSelect: (person: MessageSuggestion) => void;
}) {
  return (
    <div>
      <p className="px-1 pb-1 text-tiny font-semibold uppercase tracking-wide text-fg-subtle">{label}</p>
      <ul className="overflow-hidden rounded-button border border-border">
        {people.map((person) => {
          const checked = selected.includes(person.username);
          return (
            <li key={person.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => onSelect(person)}
                aria-pressed={mode === "GROUP" ? checked : undefined}
                className="flex min-h-14 w-full items-center gap-3 px-2 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus"
              >
                <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-semibold text-fg">{person.fullName}</span>
                  <span className="block truncate text-tiny text-fg-muted">@{person.username}</span>
                </span>
                {mode === "GROUP" ? (
                  <span
                    aria-hidden="true"
                    className={`flex size-8 items-center justify-center rounded-full border ${checked ? "border-accent bg-accent text-accent-fg" : "border-border text-fg-muted"}`}
                  >
                    {checked ? <Check className="size-4" /> : <Users className="size-4" />}
                  </span>
                ) : (
                  <span className="text-tiny font-semibold text-accent-ink">Message</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
