"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, MessageSquarePlus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/overlays";
import { TextField } from "@/components/ui/form-controls";
import { Avatar } from "@/components/ui/display";
import { SegmentedControl } from "@/components/ui/navigation";
import { apiPost } from "@/lib/posts/client";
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
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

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
        leftIcon={<MessageSquarePlus aria-hidden="true" className="size-4" />}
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
            { value: "GROUP", label: "Group" },
          ]}
        />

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
