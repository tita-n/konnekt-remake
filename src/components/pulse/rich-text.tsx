import Link from "next/link";
import { Fragment } from "react";

/**
 * The one rich-text renderer for posts, comments, bios, messages, event copy
 * and announcements.
 *
 * - http/https and www URLs become links; only those schemes are ever emitted.
 * - A long URL shows a shortened host/path, never a raw data: or javascript:
 *   string.
 * - Hashtags and mentions that the server RESOLVED become in-app links. An
 *   unresolved @name stays plain text: no link, no styling and no notification.
 * - Everything else is a React text node and is escaped by React.
 */
const TOKEN =
  /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)|(?<![\p{L}\p{N}_@])#([\p{L}\p{N}_]{1,50})|(?<![\p{L}\p{N}_@])@([a-zA-Z0-9_]{3,30})/gu;

const MENTION = /(?<![\p{L}\p{N}_@])@([a-zA-Z0-9_]{3,30})/gu;

function trimUrl(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = "";
  // Sentence punctuation and an unmatched closing bracket belong to the text.
  while (/[.,!?;:'"]$/.test(url)) {
    trailing = `${url.slice(-1)}${trailing}`;
    url = url.slice(0, -1);
  }
  while (url.endsWith(")")) {
    const opens = (url.match(/\(/g) ?? []).length;
    const closes = (url.match(/\)/g) ?? []).length;
    if (closes <= opens) break;
    trailing = `)${trailing}`;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

function safeExternal(raw: string): string | null {
  try {
    const withScheme = raw.startsWith("www.") ? `https://${raw}` : raw;
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function shortUrlLabel(href: string): string {
  try {
    const url = new URL(href);
    const label = `${url.hostname}${url.pathname}${url.search}`;
    return label.length > 48 ? `${label.slice(0, 45)}…` : label;
  } catch {
    return href.length > 48 ? `${href.slice(0, 45)}…` : href;
  }
}

export function RichText({
  body,
  className,
  mentions,
}: {
  body: string;
  className?: string;
  /** Lowercase usernames the server resolved for this exact source row. */
  mentions?: readonly string[];
}) {
  const resolved = new Set((mentions ?? []).map((handle) => handle.toLowerCase()));
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of body.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) nodes.push(<Fragment key={key++}>{body.slice(lastIndex, index)}</Fragment>);
    const raw = match[0];

    if (match[1]) {
      const { url, trailing } = trimUrl(raw);
      const href = safeExternal(url);
      if (!href) {
        nodes.push(<Fragment key={key++}>{raw}</Fragment>);
      } else {
        nodes.push(
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="break-all font-medium text-accent-ink underline underline-offset-2"
          >
            {shortUrlLabel(href)}
          </a>,
        );
        if (trailing) nodes.push(<Fragment key={key++}>{trailing}</Fragment>);
      }
    } else if (match[2]) {
      nodes.push(
        <Link
          key={key++}
          href={`/hashtag/${match[2].toLowerCase()}`}
          className="font-medium text-accent-ink underline-offset-2 hover:underline"
        >
          #{match[2]}
        </Link>,
      );
    } else {
      const handle = (match[3] ?? "").toLowerCase();
      if (resolved.has(handle)) {
        nodes.push(
          <Link
            key={key++}
            href={`/profile/${handle}`}
            className="font-medium text-accent-ink underline-offset-2 hover:underline"
          >
            @{match[3]}
          </Link>,
        );
      } else {
        nodes.push(<Fragment key={key++}>@{match[3]}</Fragment>);
      }
    }
    lastIndex = index + raw.length;
  }
  if (lastIndex < body.length) nodes.push(<Fragment key={key++}>{body.slice(lastIndex)}</Fragment>);
  return <p className={className}>{nodes}</p>;
}

/** Every @handle in a body, for the server-side resolver and edit paths. */
export function mentionHandlesIn(body: string): string[] {
  const handles = new Set<string>();
  for (const match of body.matchAll(MENTION)) {
    const handle = match[1]?.toLowerCase();
    if (handle) handles.add(handle);
    if (handles.size >= 20) break;
  }
  return [...handles];
}
