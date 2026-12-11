"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Avatar } from "@/components/ui/display";
import { retryAfterFromError } from "@/lib/read-limit";

interface Person {
  id: string;
  username: string;
  fullName: string;
  photoUrl: string | null;
}

/**
 * A textarea with the shared @mention autocomplete. Used by comments, replies,
 * group chat and bios so every composer ranks and filters the same way:
 * mutuals/follows, then same department and level, then followers, then a
 * username prefix match. The menu is a real combobox: arrow keys move the
 * active option, Enter selects, Escape closes, and every row is a large
 * touch target.
 */
export function MentionTextArea({
  id,
  value,
  onChange,
  placeholder,
  rows = 2,
  maxLength = 2_000,
  ariaLabel,
  className,
  wrapperClassName,
  disabled,
  onEnter,
  textareaRef,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  ariaLabel?: string;
  className?: string;
  wrapperClassName?: string;
  disabled?: boolean;
  /** Called for a plain Enter when the menu is closed (group chat sends). */
  onEnter?: () => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const listId = useId();
  const area = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  const [items, setItems] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);

  const token = (() => {
    const before = value.slice(0, caret);
    const match = before.match(/(?:^|[^\p{L}\p{N}_@])@([a-zA-Z0-9_]*)$/u);
    if (!match) return null;
    return { query: match[1] ?? "", length: (match[1] ?? "").length + 1 };
  })();

  const query = token?.query ?? "";

  useEffect(() => {
    if (query.length < 1) {
      setItems([]);
      setOpen(false);
      setRetryAfter(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/mentions?q=${encodeURIComponent(query)}`, {
        headers: { Accept: "application/json" },
      })
        .then(async (response) => {
          if (response.status === 429) {
            const seconds = retryAfterFromError({
              status: 429,
              retryAfter: Number(response.headers.get("retry-after")),
            });
            return { people: [] as Person[], retryAfter: seconds };
          }
          if (!response.ok) return { people: [] as Person[], retryAfter: null };
          const data = (await response.json()) as { people?: Person[] };
          return { people: data.people ?? [], retryAfter: null };
        })
        .then(({ people, retryAfter: seconds }) => {
          if (cancelled) return;
          setRetryAfter(seconds);
          setItems(people);
          setActive(0);
          setOpen(people.length > 0);
        })
        .catch(() => {
          if (!cancelled) {
            setItems([]);
            setOpen(false);
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  function select(person: Person) {
    if (!token) return;
    const before = value.slice(0, caret);
    const start = before.length - token.length;
    const next = `${value.slice(0, start)}@${person.username} ${value.slice(caret)}`.slice(0, maxLength);
    onChange(next);
    setOpen(false);
    requestAnimationFrame(() => {
      const offset = start + person.username.length + 2;
      area.current?.focus();
      area.current?.setSelectionRange(offset, offset);
      setCaret(offset);
    });
  }

  const activeOption = open ? items[active] : undefined;

  return (
    <div className={wrapperClassName ?? "relative"}>
      <textarea
        id={id}
        ref={(node) => {
          area.current = node;
          if (textareaRef) textareaRef.current = node;
        }}
        value={value}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeOption ? `${listId}-${activeOption.id}` : undefined}
        onChange={(event) => {
          onChange(event.target.value);
          setCaret(event.target.selectionStart);
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onClick={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={(event) => {
          if (open && items.length > 0) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) => (index + 1) % items.length);
              return;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => (index - 1 + items.length) % items.length);
              return;
            }
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              const person = items[active];
              if (person) select(person);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setOpen(false);
              return;
            }
          }
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            onEnter?.();
          }
        }}
        className={className}
      />
      {retryAfter !== null ? (
        <p role="status" aria-live="polite" className="mt-1 text-tiny text-fg-muted">
          Mention search is pausing. Try again in {retryAfter} second{retryAfter === 1 ? "" : "s"}.
        </p>
      ) : null}
      {open && items.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Mention suggestions"
          className="absolute bottom-full left-0 z-30 mb-1 max-h-60 w-full overflow-y-auto rounded-card border border-border bg-surface shadow-floating"
        >
          {items.map((person, index) => (
            <li
              key={person.id}
              id={`${listId}-${person.id}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? "bg-accent-soft" : undefined}
            >
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => select(person)}
                className="flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus"
              >
                <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="xs" />
                <span className="min-w-0">
                  <span className="block truncate text-small font-semibold text-fg">{person.fullName}</span>
                  <span className="block truncate text-tiny text-fg-subtle">@{person.username}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
