"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AtSign,
  BarChart2,
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  Globe,
  GraduationCap,
  GripVertical,
  Hash,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Lock,
  Plus,
  Users,
  X,
} from "lucide-react";
import type { DraftView } from "@/lib/posts/types";
import { normalizeTopicTag } from "@/lib/domain/posts";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/posts/client";
import { retryAfterFromError } from "@/lib/read-limit";
import { uploadPostImage, type UploadedPostImage } from "@/lib/client/post-image";
import {
  enqueueOutbox,
  readLocalDraft,
  saveLocalDraft,
  type LocalDraft,
  type OutboxItem,
} from "@/lib/offline/store";
import { Avatar, VerifiedTick } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/overlays";
import { Chip, TextField } from "@/components/ui/form-controls";
import { useToast } from "@/components/providers/toast-provider";
import { cn } from "@/lib/utils";
import { createDebouncedTask } from "@/lib/client/debounce";

type Mode = "POST" | "QUESTION" | "POLL";

/**
 * The editor owns its text so a keystroke renders one small component instead
 * of the whole composer. The parent receives the latest value immediately via
 * a ref and commits it to state after a short pause for validation and sync.
 */
const BodyEditor = memo(function BodyEditor({
  textareaRef,
  initial,
  label,
  placeholder,
  rows,
  className,
  autoGrow,
  onChangeRef,
  onCaret,
  onKeyDown,
  combobox,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  initial: string;
  label: string;
  placeholder: string;
  rows: number;
  className: string;
  autoGrow?: boolean;
  onChangeRef: RefObject<(value: string) => void>;
  onCaret: (value: number) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  combobox?: { expanded: boolean; controls: string; active?: string };
}) {
  const [text, setText] = useState(initial);
  return (
    <>
      <textarea
        id="post-body"
        ref={textareaRef}
        aria-label={label}
        value={text}
        onSelect={(event) => onCaret(event.currentTarget.selectionStart)}
        onChange={(event) => {
          const next = event.target.value.slice(0, 2000);
          setText(next);
          onCaret(event.currentTarget.selectionStart);
          onChangeRef.current(next);
          if (autoGrow) {
            const node = event.currentTarget;
            node.style.height = "auto";
            node.style.height = `${Math.min(node.scrollHeight, 380)}px`;
          }
        }}
        rows={rows}
        placeholder={placeholder}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={combobox?.expanded ?? false}
        aria-controls={combobox?.controls}
        aria-activedescendant={combobox?.active}
        className={className}
      />
      <p className={cn("mt-1 text-right text-tiny tabular-nums", text.length > 1900 ? "text-warning" : "text-fg-subtle")}>
        {text.length} / 2000
      </p>
    </>
  );
});

interface ComposerViewer {
  id: string;
  universityName?: string;
  fullName: string;
  username: string;
  photoUrl: string | null;
  level: number;
  departmentName: string;
}

interface AudienceChoice {
  id: string;
  label: string;
  description: string;
  scope: string;
  communityId?: string;
  iconUrl?: string | null;
  rules?: Array<{ title: string; body: string }>;
}

export interface AdvancedScope {
  id: string;
  label: string;
  path: string[];
  layer: "university" | "college" | "faculty" | "department";
  levels: number[];
}

interface AdvancedAudience {
  path: string[];
  levels: number[];
  label: string;
}

function summarizeAudience(scope: AdvancedScope | undefined, levels: number[], universityName?: string): string {
  if (!scope) return "Selected students";
  const sorted = [...levels].sort((a, b) => a - b);
  const levelText =
    sorted.length === 0
      ? "All levels"
      : sorted.length === 1
        ? `${sorted[0]} level`
        : `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]} level`;
  if (scope.layer === "university") {
    const publicLabel = universityName ? `Public · ${universityName}` : "Public";
    return sorted.length === 0 ? publicLabel : `${levelText} students, university-wide`;
  }
  return sorted.length === 0 ? `All students of ${scope.label}` : `${levelText} students of ${scope.label}`;
}

export function Composer({
  viewer,
  audiences,
  advancedScopes,
  initialType,
  initialDraft,
}: {
  viewer: ComposerViewer;
  audiences: AudienceChoice[];
  advancedScopes?: AdvancedScope[];
  initialType: Mode;
  initialDraft?: DraftView | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const initialMode: Mode =
    initialDraft?.type === "QUESTION" || initialDraft?.type === "POLL" || initialDraft?.type === "POST"
      ? initialDraft.type
      : initialType;
  const [mode, setMode] = useState<Mode>(initialMode);
  const [online, setOnline] = useState(true);
  const [body, setBody] = useState(initialDraft?.payload.body ?? "");
  const [bodyResetKey, setBodyResetKey] = useState(0);
  const [questionTitle, setQuestionTitle] = useState(initialDraft?.payload.questionTitle ?? "");
  const [topicTag, setTopicTag] = useState(initialDraft?.payload.topicTag ?? "");
  const [editingTopic, setEditingTopic] = useState(!(initialDraft?.payload.topicTag));
  const [pollOptions, setPollOptions] = useState<string[]>(
    initialDraft?.payload.pollOptions?.length ? initialDraft.payload.pollOptions : ["", ""],
  );
  const [pollDays, setPollDays] = useState<1 | 3 | 7>((initialDraft?.payload.pollDurationDays as 1 | 3 | 7) ?? 1);
  const [media, setMedia] = useState<UploadedPostImage[]>(
    (initialDraft?.payload.media ?? []).map((item) => ({ ...item, alt: item.alt ?? null })),
  );
  const [audienceId, setAudienceId] = useState(
    initialDraft?.audience.id ??
      audiences.find((option) => option.scope === "level")?.id ??
      audiences[audiences.length - 1]?.id ??
      "",
  );
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [audienceDraft, setAudienceDraft] = useState(audienceId);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advancedAudience, setAdvancedAudience] = useState<AdvancedAudience | null>(null);
  const [scopeId, setScopeId] = useState(advancedScopes?.[0]?.id ?? "");
  const [advancedLevels, setAdvancedLevels] = useState<number[]>([]);
  const [reach, setReach] = useState<number | null>(null);
  const [scopeSearch, setScopeSearch] = useState("");
  const selectedScope = advancedScopes?.find((scope) => scope.id === scopeId);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientDraftId, setClientDraftId] = useState(initialDraft?.clientDraftId ?? crypto.randomUUID());
  const [draftVersion, setDraftVersion] = useState(initialDraft?.version ?? 0);
  const [draftState, setDraftState] = useState<"idle" | "saving" | "saved" | "device">(
    initialDraft ? "saved" : "idle",
  );
  const [restoredNotice, setRestoredNotice] = useState(Boolean(initialDraft));
  const [suggestions, setSuggestions] = useState<
    | { kind: "mention"; items: Array<{ username: string; fullName: string; photoUrl: string | null }> }
    | { kind: "hashtag"; items: string[] }
    | null
  >(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  const [mentionNotice, setMentionNotice] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const caret = useRef(0);
  const idempotencyKey = useRef(crypto.randomUUID());
  useEffect(() => {
    if (!advancedOpen || !selectedScope) return;
    let cancelled = false;
    setReach(null);
    void apiPost<{ reach: number }>("/api/audience/reach", {
      path: selectedScope.path,
      levels: advancedLevels,
    })
      .then((result) => {
        if (!cancelled) setReach(result.reach);
      })
      .catch(() => {
        if (!cancelled) setReach(null);
      });
    return () => {
      cancelled = true;
    };
  }, [advancedOpen, selectedScope, advancedLevels]);

  const audience = audiences.find((option) => option.id === audienceId) ?? audiences[0];
  const contextKey = audience?.communityId ? `community:${audience.communityId}` : mode.toLowerCase();
  const draftVersionRef = useRef(draftVersion);
  const clientDraftIdRef = useRef(clientDraftId);
  const lastSynced = useRef<string>(initialDraft ? "" : "");
  const syncing = useRef(false);
  const syncInFlight = useRef<Promise<void> | null>(null);
  const latest = useRef({ body: "", mode, payload: {} as Record<string, unknown>, audience: {} as Record<string, unknown> });
  const blobs = useRef<Blob[]>([]);
  const restoredLocal = useRef(false);
  const postingRef = useRef(false);
  const bodyRef = useRef(initialDraft?.payload.body ?? "");
  const bodyChangeRef = useRef<(value: string) => void>(() => undefined);
  const bodyCommit = useRef(createDebouncedTask<string>((value) => setBody(value), 150));
  const localSaver = useRef(
    createDebouncedTask<LocalDraft>((draft) => {
      void saveLocalDraft(draft).then(() => {
        setDraftState(navigator.onLine ? "saved" : "device");
      });
    }, 300),
  );
  const hasContent =
    Boolean(body.trim()) || Boolean(questionTitle.trim()) || media.length > 0 || pollOptions.some((option) => option.trim());

  const draftPayload = useMemo(
    () => ({
      body,
      questionTitle,
      topicTag,
      pollOptions,
      pollDurationDays: pollDays,
      media,
    }),
    [body, questionTitle, topicTag, pollOptions, pollDays, media],
  );
  const draftAudience = useMemo(
    () => ({
      id: advancedAudience ? "" : audience?.id,
      label: advancedAudience?.label ?? audience?.label,
      communityId: advancedAudience ? undefined : audience?.communityId,
      ...(advancedAudience
        ? { advanced: { path: advancedAudience.path, levels: advancedAudience.levels } }
        : {}),
    }),
    [audience?.id, audience?.label, audience?.communityId, advancedAudience],
  );
  latest.current = { body, mode, payload: draftPayload, audience: draftAudience };
  draftVersionRef.current = draftVersion;
  clientDraftIdRef.current = clientDraftId;
  bodyChangeRef.current = (value) => {
    bodyRef.current = value;
    bodyCommit.current.schedule(value);
    const payload = {
      body: value,
      questionTitle,
      topicTag,
      pollOptions,
      pollDurationDays: pollDays,
      media,
    };
    latest.current = { body: value, mode, payload, audience: draftAudience };
    if (value.trim() || questionTitle.trim() || media.length > 0 || pollOptions.some((option) => option.trim())) {
      localSaver.current.schedule({
        key: `${viewer.id}:${clientDraftIdRef.current}`,
        userId: viewer.id,
        clientDraftId: clientDraftIdRef.current,
        contextKey,
        type: mode,
        version: draftVersionRef.current,
        clientUpdatedAt: new Date().toISOString(),
        payload,
        audience: draftAudience,
      });
    }
  };

  useEffect(
    () => () => {
      bodyCommit.current.cancel();
      localSaver.current.cancel();
    },
    [],
  );

  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (mode !== "POLL" && pollOptions.length === 0) setPollOptions(["", ""]);
  }, [mode, pollOptions.length]);

  // Offline fallback: if the server had nothing to restore, use the newest
  // local snapshot for this composer context. Runs once.
  useEffect(() => {
    if (initialDraft || restoredLocal.current) return;
    restoredLocal.current = true;
    void readLocalDraft(viewer.id, contextKey).then((local) => {
      if (!local) return;
      const fresh = Date.now() - new Date(local.clientUpdatedAt).getTime() < 7 * 24 * 60 * 60 * 1000;
      if (!fresh || !local.payload) return;
      setClientDraftId(local.clientDraftId);
      setDraftVersion(local.version);
      bodyRef.current = typeof local.payload.body === "string" ? local.payload.body : "";
      setBody(bodyRef.current);
      setBodyResetKey((value) => value + 1);
      setQuestionTitle(typeof local.payload.questionTitle === "string" ? local.payload.questionTitle : "");
      setPollOptions(Array.isArray(local.payload.pollOptions) ? (local.payload.pollOptions as string[]) : ["", ""]);
      setMedia(Array.isArray(local.payload.media) ? (local.payload.media as UploadedPostImage[]) : []);
      setRestoredNotice(true);
      setDraftState("device");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Local-first snapshot: 300 ms after typing stops, write to this device only.
  // This never blocks a keystroke and works offline.
  useEffect(() => {
    if (!hasContent) return;
    setDraftState((current) => (current === "device" ? current : "saving"));
    const saver = localSaver.current;
    saver.schedule({
      key: `${viewer.id}:${clientDraftIdRef.current}`,
      userId: viewer.id,
      clientDraftId: clientDraftIdRef.current,
      contextKey,
      type: mode,
      version: draftVersionRef.current,
      clientUpdatedAt: new Date().toISOString(),
      payload: latest.current.payload,
      audience: latest.current.audience,
      ...(blobs.current.length > 0 ? { blobs: blobs.current.slice(0, 4) } : {}),
    });
    return () => saver.cancel();
  }, [body, questionTitle, topicTag, pollOptions, pollDays, media, mode, contextKey, hasContent, viewer.id]);

  // Server sync: 2 s after the last change, only when content changed. Blur,
  // tab hide and pagehide flush with keepalive.
  const syncDraft = useRef<(keepalive?: boolean) => Promise<void>>(async () => undefined);
  const syncDraftNow = async (keepalive = false) => {
    if (postingRef.current) return;
    if (!hasContent || syncing.current || !navigator.onLine) {
      if (!navigator.onLine && hasContent) setDraftState("device");
      return;
    }
    const snapshot = JSON.stringify({ payload: latest.current.payload, audience: latest.current.audience, type: latest.current.mode });
    if (snapshot === lastSynced.current) return;
    syncing.current = true;
    setDraftState("saving");
    const task = (async () => {
      try {
        const saved = await apiPut<{ version: number }>(
          "/api/drafts",
          {
            clientDraftId: clientDraftIdRef.current,
            contextKey,
            type: latest.current.mode,
            version: draftVersionRef.current || undefined,
            clientUpdatedAt: new Date().toISOString(),
            payload: latest.current.payload,
            audience: latest.current.audience,
          },
          { keepalive },
        );
        setDraftVersion(saved.version);
        draftVersionRef.current = saved.version;
        lastSynced.current = snapshot;
        setDraftState("saved");
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === "draft_conflict") {
          const current = (err.details as { draft?: { version?: number } } | undefined)?.draft;
          if (current?.version) {
            setDraftVersion(current.version);
            draftVersionRef.current = current.version;
          }
          lastSynced.current = snapshot;
          setDraftState("saved");
        } else {
          setDraftState("device");
        }
      } finally {
        syncing.current = false;
      }
    })();
    syncInFlight.current = task;
    try {
      await task;
    } finally {
      if (syncInFlight.current === task) syncInFlight.current = null;
    }
  };
  syncDraft.current = syncDraftNow;

  useEffect(() => {
    if (!hasContent) return;
    const timer = window.setTimeout(() => void syncDraft.current(false), 2000);
    return () => window.clearTimeout(timer);
  }, [body, questionTitle, topicTag, pollOptions, pollDays, media, mode, audienceId, hasContent]);

  useEffect(() => {
    const flush = () => void syncDraft.current(true);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onBlur = () => flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", onBlur);
    window.addEventListener("online", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("online", flush);
    };
  }, []);

  // Parsing mentions and hashtags is debounced instead of deferred per
  // keystroke: one extra render after typing stops, not two on every key.
  const [parseBody, setParseBody] = useState(body);
  useEffect(() => {
    const timer = window.setTimeout(() => setParseBody(body), 400);
    return () => window.clearTimeout(timer);
  }, [body]);

  useEffect(() => {
    const value = parseBody.slice(0, caret.current);
    const match = value.match(/([@#])([\p{L}\p{N}_]*)$/u);
    if (!match) {
      setSuggestions(null);
      return;
    }
    const symbol = match[1];
    const query = match[2] ?? "";
    if (!query) {
      setSuggestions(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        if (symbol === "@") {
          const { data } = await apiGet<{ people: Array<{ username: string; fullName: string; photoUrl: string | null }> }>(
            `/api/mentions?q=${encodeURIComponent(query)}`,
          );
          if (!cancelled) {
            setSuggestions({ kind: "mention", items: data.people });
            setSuggestionIndex(0);
            setMentionNotice(null);
          }
        } else {
          const { data } = await apiGet<{ tags: string[] }>(`/api/hashtags?q=${encodeURIComponent(query)}`);
          if (!cancelled) {
            setSuggestions({ kind: "hashtag", items: data.tags });
            setSuggestionIndex(0);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setSuggestions(null);
          const seconds = symbol === "@" ? retryAfterFromError(error) : null;
          setMentionNotice(
            seconds !== null ? `Mention search is pausing. Try again in ${seconds} second${seconds === 1 ? "" : "s"}.` : null,
          );
        }
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [parseBody]);

  function insert(token: string, replaceLength = 0) {
    const node = textarea.current;
    const current = bodyRef.current;
    const position = node?.selectionStart ?? current.length;
    const before = current.slice(0, Math.max(0, position - replaceLength));
    const after = current.slice(position);
    const next = `${before}${token}${after}`.slice(0, 2000);
    bodyRef.current = next;
    setBody(next);
    setBodyResetKey((value) => value + 1);
    setSuggestions(null);
    requestAnimationFrame(() => {
      node?.focus();
      const offset = before.length + token.length;
      node?.setSelectionRange(offset, offset);
    });
  }

  function applySuggestion(value: string) {
    const node = textarea.current;
    const position = node?.selectionStart ?? bodyRef.current.length;
    const before = bodyRef.current.slice(0, position);
    const match = before.match(/([@#])([\p{L}\p{N}_]*)$/u);
    if (!match) return;
    const replaceLength = match[0].length;
    insert(value.startsWith("#") || value.startsWith("@") ? `${value} ` : `@${value} `, replaceLength);
  }

  function suggestionValue(index: number): string | null {
    if (!suggestions) return null;
    const item = suggestions.items[index];
    if (item === undefined) return null;
    return suggestions.kind === "mention" ? (item as { username: string }).username : `#${item}`;
  }

  function onComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const count = suggestions?.items.length ?? 0;
    if (count === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSuggestionIndex((index) => (index + 1) % count);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSuggestionIndex((index) => (index - 1 + count) % count);
      return;
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      const value = suggestionValue(suggestionIndex);
      if (value) {
        event.preventDefault();
        applySuggestion(value);
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setSuggestions(null);
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const room = 4 - media.length;
    if (room <= 0) {
      toast({ title: "Four images is the limit", variant: "error" });
      return;
    }
    setUploading(true);
    setError(null);
    const selected = Array.from(files).slice(0, room);
    // Keep the original blobs locally until the upload succeeds, so an offline
    // or failed upload can still be restored with the draft.
    blobs.current = [...blobs.current, ...selected].slice(0, 4);
    let uploadedCount = 0;
    try {
      for (const file of selected) {
        const uploaded = await uploadPostImage(file);
        uploadedCount += 1;
        setMedia((current) => [...current, uploaded].slice(0, 4));
      }
    } catch (err) {
      toast({ title: "Couldn't add that image", description: err instanceof Error ? err.message : undefined, variant: "error" });
    } finally {
      blobs.current = blobs.current.slice(uploadedCount);
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
      if (cameraInput.current) cameraInput.current.value = "";
    }
  }

  function validate(): string | null {
    const text = bodyRef.current;
    if (mode === "POLL") {
      const options = pollOptions.map((option) => option.trim()).filter(Boolean);
      if (!text.trim()) return "Ask a poll question first.";
      if (options.length < 2) return "Add at least two options.";
      if (new Set(options.map((option) => option.toLowerCase())).size !== options.length) return "Each option needs to be different.";
    }
    if (mode === "QUESTION") {
      if (questionTitle.trim().length < 8) return "Give your question a clear title (at least 8 characters).";
      if (topicTag.trim() && !normalizeTopicTag(topicTag)) {
        return "Use letters, numbers, spaces, hyphens or common punctuation (up to 40 characters).";
      }
      if (!text.trim()) return "Add a little detail so people can help.";
    }
    if (mode === "POST" && !text.trim() && media.length === 0) return "Write something or attach an image.";
    if (text.length > 2000) return "Posts can be up to 2,000 characters.";
    return null;
  }

  async function submit() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSubmitting(true);
    setError(null);
    const payload = {
      type: mode,
      body: bodyRef.current,
      audienceId: advancedAudience || audience?.communityId ? "" : (audience?.id ?? ""),
      ...(advancedAudience
        ? { audience: { path: advancedAudience.path, levels: advancedAudience.levels } }
        : {}),
      communityId: advancedAudience ? undefined : audience?.communityId,
      questionTitle: mode === "QUESTION" ? questionTitle : undefined,
      topicTag: mode === "QUESTION" ? (topicTag.trim() ? normalizeTopicTag(topicTag) ?? undefined : undefined) : undefined,
      pollOptions: mode === "POLL" ? pollOptions : undefined,
      pollDurationDays: mode === "POLL" ? pollDays : undefined,
      media,
      idempotencyKey: idempotencyKey.current,
      // Deleted after the server accepts the post, so a failure keeps the draft.
      _draftClientDraftId: clientDraftIdRef.current,
    };
    postingRef.current = true;
    // Clicking Post blurs the editor first, which may have started a keepalive
    // draft PUT. Finish it before queueing so the post's cleanup cannot race a
    // late save that would resurrect the draft.
    localSaver.current.cancel();
    bodyCommit.current.cancel();
    try {
      if (syncInFlight.current) await syncInFlight.current;
      // Posting feels instant: queue the intent (idempotent) and leave at once.
      // Pulse shows it as Posting…, then reconciles with the server.
      const item: OutboxItem = {
        id: `${viewer.id}-${idempotencyKey.current}`,
        userId: viewer.id,
        createdAt: new Date().toISOString(),
        attempts: 0,
        status: "sending",
        payload,
      };
      await enqueueOutbox(item);
      toast({
        key: item.id,
        title: online ? "Posting…" : "Queued",
        description: online ? "It will appear at the top of Pulse." : "It will send when you're back online.",
      });
      // A client-side navigation cannot complete while offline; stay put and
      // keep the queued confirmation visible. Pulse flushes it on reconnect.
      if (online) router.push("/pulse");
    } catch (err) {
      postingRef.current = false;
      setError(err instanceof Error ? err.message : "Couldn't queue that post.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh bg-surface text-fg">
      <header className="sticky top-0 z-40 border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-2 px-3">
          <Link href="/pulse" aria-label="Close composer" className="flex size-11 items-center justify-center rounded-full text-fg hover:bg-surface-2">
            <X aria-hidden="true" className="size-5" />
          </Link>
          <div className="min-w-0 flex-1 text-center">
            <p className="font-display text-[1.0625rem] font-bold text-fg">
              {mode === "POST" ? "Post" : mode === "QUESTION" ? "Question" : "Poll"}
            </p>
            {draftState !== "idle" ? (
              <p role="status" className="text-[0.6875rem] text-fg-subtle">
                {draftState === "saving"
                  ? "Saving…"
                  : draftState === "device"
                    ? "Saved on this device"
                    : "Saved"}
              </p>
            ) : null}
          </div>
          <Button size="sm" data-rum-tap="post" className="rounded-full px-5 font-semibold" onClick={() => void submit()} loading={submitting} loadingLabel="Posting…">
            Post
          </Button>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-2xl flex-col px-4 pb-6 pt-4">
        <div className="flex-1">
          <div className="flex items-start gap-3">
            <Avatar name={viewer.fullName} seed={viewer.username} src={viewer.photoUrl} size="md" className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-[0.9375rem] font-bold text-fg">{viewer.fullName}</p>
                <VerifiedTick />
              </div>
              <p className="truncate text-small text-fg-muted">@{viewer.username}</p>
              <button
                type="button"
                onClick={() => { setAudienceDraft(audienceId); setAudienceOpen(true); }}
                className="mt-2.5 inline-flex -my-1.5 min-h-11 items-center gap-1.5 rounded-full bg-accent-soft px-3.5 text-small font-semibold text-accent-soft-fg transition hover:bg-accent-soft/80"
              >
                <Users aria-hidden="true" className="size-3.5 text-accent-ink" />
                <span>Posting to: {advancedAudience?.label ?? audience?.label ?? "your audience"}</span>
                <ChevronDown aria-hidden="true" className="size-3.5 text-accent-ink" />
              </button>
            </div>
          </div>

          {mode === "QUESTION" ? (
            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="question-title" className="block text-small font-medium text-fg-muted">Ask a clear question</label>
                <textarea
                  id="question-title"
                  rows={2}
                  value={questionTitle}
                  onChange={(event) => setQuestionTitle(event.target.value.replaceAll("\n", " ").slice(0, 140))}
                  placeholder="Does anyone have the CSC 204 past questions?"
                  className="mt-1.5 w-full resize-none rounded-[12px] border border-border bg-surface px-3.5 py-2.5 text-[0.9375rem] font-medium leading-snug text-fg placeholder:text-fg-subtle focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="topic-tag" className="block text-small font-medium text-fg-muted">Topic (optional)</label>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  {topicTag && !editingTopic ? (
                    <span className="inline-flex -my-1 min-h-11 items-center gap-1.5 rounded-full bg-accent-soft px-3.5 text-small font-semibold text-accent-soft-fg">
                      <span>{topicTag}</span>
                      <button
                        type="button"
                        aria-label="Clear topic"
                        onClick={() => { setTopicTag(""); setEditingTopic(true); }}
                        className="rounded-full p-0.5 text-accent-ink hover:bg-surface/60"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    </span>
                  ) : null}
                  <input
                    id="topic-tag"
                    value={topicTag}
                    onFocus={() => setEditingTopic(true)}
                    onBlur={() => { if (topicTag.trim()) setEditingTopic(false); }}
                    onChange={(event) => setTopicTag(event.target.value.replace(/^#/, "").slice(0, 40))}
                    placeholder={topicTag && !editingTopic ? "Change topic…" : "e.g. CSC 204"}
                    className={cn(
                      "min-h-11 rounded-[12px] border border-border bg-surface px-3.5 text-small text-fg placeholder:text-fg-subtle focus:border-accent",
                      topicTag && !editingTopic ? "sr-only" : "w-full",
                    )}
                  />
                </div>
                <p className="mt-1 text-tiny text-fg-subtle">
                  Letters, numbers, spaces, hyphens or common punctuation · up to 40 characters.
                </p>
              </div>

              <div>
                <label htmlFor="post-body" className="block text-small font-medium text-fg-muted">Details</label>
                <textarea
                  id="post-body"
                  ref={textarea}
                  value={body}
                  onSelect={(event) => { caret.current = event.currentTarget.selectionStart; }}
                  onChange={(event) => {
                    bodyRef.current = event.target.value.slice(0, 2000);
                    setBody(bodyRef.current);
                    caret.current = event.currentTarget.selectionStart;
                  }}
                  rows={4}
                  placeholder="Add more details (optional)…"
                  className="mt-1.5 min-h-[120px] w-full resize-none rounded-[12px] border border-border bg-surface p-3.5 text-[0.9375rem] leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent"
                />
                <p className={cn("mt-1 text-right text-tiny tabular-nums", body.length > 1900 ? "text-warning" : "text-fg-subtle")}>
                  {body.length} / 2000
                </p>
              </div>
            </div>
          ) : mode === "POLL" ? (
            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="post-body" className="block text-small font-medium text-fg-muted">Poll question</label>
                <input
                  id="post-body"
                  value={body}
                  onChange={(event) => {
                    bodyRef.current = event.target.value.slice(0, 500);
                    setBody(bodyRef.current);
                  }}
                  placeholder="Best place to study at night?"
                  className="mt-1.5 h-12 w-full rounded-[12px] border border-border bg-surface px-3.5 text-[0.9375rem] font-medium text-fg placeholder:text-fg-subtle focus:border-accent"
                />
              </div>

              <fieldset>
                <legend className="text-small font-medium text-fg-muted">Poll options</legend>
                <div className="mt-1.5 space-y-2">
                  {pollOptions.map((option, index) => (
                    <div key={index} className="flex items-center gap-1.5 rounded-[12px] border border-border bg-surface px-2 focus-within:border-accent">
                      <GripVertical aria-hidden="true" className="size-4 shrink-0 text-fg-subtle" />
                      <input
                        aria-label={`Option ${index + 1}`}
                        value={option}
                        onChange={(event) =>
                          setPollOptions((current) => current.map((value, position) => (position === index ? event.target.value.slice(0, 80) : value)))
                        }
                        placeholder={index === 0 ? "University Library" : index === 1 ? "Faculty Reading Room" : "Another option"}
                        className="h-11 min-w-0 flex-1 border-0 bg-transparent text-[0.9375rem] text-fg placeholder:text-fg-subtle focus:outline-none"
                      />
                      <div className="flex shrink-0 items-center">
                        {pollOptions.length > 2 && index > 0 ? (
                          <button
                            type="button"
                            aria-label={`Move option ${index + 1} up`}
                            onClick={() =>
                              setPollOptions((current) => {
                                if (index === 0) return current;
                                const copy = [...current];
                                [copy[index - 1], copy[index]] = [copy[index]!, copy[index - 1]!];
                                return copy;
                              })
                            }
                            className="flex -m-1.5 size-11 items-center justify-center rounded-full text-fg-subtle hover:bg-surface-2 hover:text-fg"
                          >
                            <ChevronUp aria-hidden="true" className="size-3.5" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          aria-label={pollOptions.length > 2 ? `Remove answer ${index + 1}` : `Clear answer ${index + 1}`}
                          onClick={() => {
                            if (pollOptions.length > 2) {
                              setPollOptions((current) => current.filter((_, position) => position !== index));
                            } else {
                              setPollOptions((current) => current.map((value, position) => (position === index ? "" : value)));
                            }
                          }}
                          className="flex -m-1.5 size-11 items-center justify-center rounded-full text-fg-subtle hover:bg-surface-2 hover:text-fg"
                        >
                          <X aria-hidden="true" className="size-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {pollOptions.length < 4 ? (
                  <button
                    type="button"
                    onClick={() => setPollOptions((current) => [...current, ""])}
                    className="mt-2.5 flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] bg-accent-soft text-small font-semibold text-accent-soft-fg transition hover:bg-accent-soft/80"
                  >
                    <Plus aria-hidden="true" className="size-4" /> Add option
                  </button>
                ) : null}

                <div className="mt-3.5 flex items-center gap-2.5 text-small">
                  <Clock aria-hidden="true" className="size-4 text-fg-muted" />
                  <label htmlFor="poll-duration" className="text-fg-muted">Duration:</label>
                  <select
                    id="poll-duration"
                    value={pollDays}
                    onChange={(event) => setPollDays(Number(event.target.value) as 1 | 3 | 7)}
                    className="-my-1.5 min-h-11 rounded-full bg-accent-soft px-3 text-small font-semibold text-accent-soft-fg focus:outline-none"
                  >
                    <option value={1}>1 day</option>
                    <option value={3}>3 days</option>
                    <option value={7}>7 days</option>
                  </select>
                </div>
              </fieldset>
            </div>
          ) : (
            <div className="mt-3">
              <BodyEditor
                key={`editor-${bodyResetKey}`}
                textareaRef={textarea}
                initial={body}
                label="What's happening on campus?"
                placeholder="What's happening on campus?"
                rows={5}
                autoGrow
                onChangeRef={bodyChangeRef}
                onCaret={(value) => { caret.current = value; }}
                onKeyDown={onComposerKeyDown}
                combobox={{
                  expanded: Boolean(suggestions && suggestions.items.length > 0),
                  controls: "composer-suggestions",
                  active:
                    suggestions && suggestions.items.length > 0
                      ? `composer-suggestion-${suggestionIndex}`
                      : undefined,
                }}
                className="min-h-36 w-full resize-none border-0 bg-transparent px-0 py-3 text-[1.0625rem] leading-relaxed text-fg placeholder:text-fg-subtle focus:outline-none focus-visible:outline-none"
              />
            </div>
          )}

          {mentionNotice ? (
            <p role="status" aria-live="polite" className="mt-2 text-tiny text-fg-muted">
              {mentionNotice}
            </p>
          ) : null}

          {suggestions && suggestions.items.length > 0 ? (
            <div className="mt-2 overflow-hidden rounded-card border border-border bg-surface shadow-floating">
              <p className="border-b border-border px-3 py-1.5 text-tiny font-semibold uppercase tracking-wide text-fg-subtle">
                {suggestions.kind === "mention" ? "People at your university" : "Hashtags"}
              </p>
              <ul id="composer-suggestions" role="listbox" aria-label="Mention suggestions" className="max-h-52 overflow-y-auto">
                {suggestions.kind === "mention"
                  ? (suggestions.items as Array<{ username: string; fullName: string; photoUrl: string | null }>).map((person, index) => (
                      <li
                        key={person.username}
                        id={`composer-suggestion-${index}`}
                        role="option"
                        aria-selected={index === suggestionIndex}
                        className={index === suggestionIndex ? "bg-accent-soft" : undefined}
                      >
                        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => applySuggestion(person.username)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-surface-2">
                          <Avatar name={person.fullName} seed={person.username} src={person.photoUrl} size="xs" />
                          <span className="min-w-0">
                            <span className="block truncate text-small font-semibold text-fg">{person.fullName}</span>
                            <span className="block truncate text-tiny text-fg-subtle">@{person.username}</span>
                          </span>
                        </button>
                      </li>
                    ))
                  : (suggestions.items as string[]).map((tag, index) => (
                      <li
                        key={tag}
                        id={`composer-suggestion-${index}`}
                        role="option"
                        aria-selected={index === suggestionIndex}
                        className={index === suggestionIndex ? "bg-accent-soft" : undefined}
                      >
                        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => applySuggestion(`#${tag}`)} className="block w-full px-3 py-2 text-left text-small text-fg hover:bg-surface-2">
                          #{tag}
                        </button>
                      </li>
                    ))}
              </ul>
            </div>
          ) : null}

          {media.length > 0 ? (
            <ul className="mt-3 grid grid-cols-2 gap-2.5">
              {media.map((item, index) => (
                <li key={item.publicId} className="group relative overflow-hidden rounded-[14px] border border-border bg-surface-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt={item.alt ?? ""} width={item.width} height={item.height} className="aspect-[4/3] w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove image ${index + 1}`}
                    onClick={() => setMedia((current) => current.filter((_, position) => position !== index))}
                    className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-surface/95 text-fg shadow-card transition hover:bg-surface"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {restoredNotice ? (
            <p className="mt-3 rounded-card border border-border bg-surface-2 px-3 py-2 text-small text-fg-muted">
              Picked up where you left off. Your draft is private to you.
            </p>
          ) : null}
          {!online ? (
            <p className="mt-3 rounded-card border border-warning/30 bg-warning-soft px-3 py-2 text-small text-warning">
              You&apos;re offline. This post will join your outbox and send when you reconnect.
            </p>
          ) : null}
          {error ? <p role="alert" className="mt-3 rounded-card border border-danger/30 bg-danger-soft px-3 py-2 text-small text-danger">{error}</p> : null}
        </div>

        <div className="sticky bottom-3 mt-5">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            id="composer-images"
            aria-label="Attach images to this post"
            onChange={(event) => void addFiles(event.target.files)}
            disabled={mode === "POLL"}
          />
          <input
            ref={cameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            id="composer-camera"
            aria-label="Take a photo for this post"
            onChange={(event) => void addFiles(event.target.files)}
            disabled={mode === "POLL"}
          />
          <div className="grid grid-cols-5 items-center rounded-[14px] border border-border bg-surface py-1 shadow-card">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={mode === "POLL" || uploading || media.length >= 4}
              aria-label="Add images"
              className="flex h-11 items-center justify-center rounded-[10px] text-fg hover:bg-surface-2 disabled:opacity-40"
            >
              {uploading ? <Loader2 aria-hidden="true" className="size-5 animate-spin" /> : <ImageIcon aria-hidden="true" className="size-5" />}
            </button>
            <button
              type="button"
              onClick={() => cameraInput.current?.click()}
              disabled={mode === "POLL" || uploading || media.length >= 4}
              aria-label="Take photo"
              className="flex h-11 items-center justify-center rounded-[10px] text-fg hover:bg-surface-2 disabled:opacity-40"
            >
              <Camera aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => setMode((current) => (current === "POLL" ? "POST" : "POLL"))}
              aria-label={mode === "POLL" ? "Switch to post" : "Create poll"}
              className={cn(
                "flex h-11 items-center justify-center rounded-[10px] hover:bg-surface-2",
                mode === "POLL" ? "text-accent-ink" : "text-fg",
              )}
            >
              <BarChart2 aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => insert("@")}
              aria-label="Mention someone"
              className="flex h-11 items-center justify-center rounded-[10px] text-fg hover:bg-surface-2"
            >
              <AtSign aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => insert("#")}
              aria-label="Add hashtag"
              className="flex h-11 items-center justify-center rounded-[10px] text-fg hover:bg-surface-2"
            >
              <Hash aria-hidden="true" className="size-5" />
            </button>
          </div>
          <p className="mt-2.5 flex items-center justify-center gap-1 text-tiny text-fg-subtle">
            <Lock aria-hidden="true" className="size-3" />
            Only {advancedAudience?.label ?? audience?.description ?? "your audience"} can see this
          </p>
        </div>
      </main>

      <BottomSheet
        open={audienceOpen}
        onClose={() => setAudienceOpen(false)}
        title="Who can see this?"
        hideClose
        footer={
          <Button
            fullWidth
            size="lg"
            className="rounded-full"
            onClick={() => { setAudienceId(audienceDraft); setAudienceOpen(false); }}
          >
            Done
          </Button>
        }
      >
        <div className="space-y-2 pb-2">
          {audiences.map((option) => {
            const selected = audienceDraft === option.id;
            const ScopeIcon =
              option.scope === "community"
                ? Users
                : option.scope === "university"
                  ? Globe
                  : option.scope === "college" || option.scope === "faculty"
                    ? GraduationCap
                    : option.scope === "department"
                      ? Layers
                      : Users;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setAudienceDraft(option.id)}
                className={cn(
                  "flex min-h-[60px] w-full items-center gap-3 rounded-[14px] border px-3.5 py-2.5 text-left transition",
                  selected ? "border-accent/40 bg-accent-soft" : "border-border bg-surface hover:bg-surface-2",
                )}
              >
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", selected ? "text-accent-ink" : "text-fg")}>
                  <ScopeIcon aria-hidden="true" className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[0.9375rem] font-bold", selected ? "text-accent-soft-fg" : "text-fg")}>{option.label}</span>
                  <span className="block truncate text-tiny text-fg-muted">{option.description}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                    selected ? "border-accent bg-accent" : "border-border-strong",
                  )}
                >
                  {selected ? <span className="size-2 rounded-full bg-surface" /> : null}
                </span>
              </button>
            );
          })}
          {advancedScopes && advancedScopes.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setAudienceOpen(false);
                setAdvancedOpen(true);
                if (advancedAudience) {
                  const matching = advancedScopes.find(
                    (scope) => scope.path.join("/") === advancedAudience.path.join("/"),
                  );
                  if (matching) setScopeId(matching.id);
                  setAdvancedLevels(advancedAudience.levels);
                }
              }}
              className="flex min-h-[60px] w-full items-center gap-3 rounded-[14px] border border-dashed border-border-strong bg-surface px-3.5 py-2.5 text-left transition hover:bg-surface-2"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full text-accent-ink">
                <Layers aria-hidden="true" className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-bold text-fg">Choose a scope and levels</span>
                <span className="block text-tiny text-fg-muted">For officers and staff</span>
              </span>
              <ChevronDown aria-hidden="true" className="size-4 -rotate-90 text-fg-subtle" />
            </button>
          ) : null}
        </div>
        <p className="mt-1 flex items-center gap-2 px-1 pb-1 text-tiny text-fg-muted">
          <Info aria-hidden="true" className="size-4 shrink-0 text-fg-subtle" />
          {audienceDraft.startsWith("community:")
            ? "This post appears in the community and not in your academic feed."
            : "Only people in this audience will see your post."}
        </p>
      </BottomSheet>

      <BottomSheet
        open={advancedOpen}
        onClose={() => setAdvancedOpen(false)}
        title="Choose a scope and levels"
        footer={
          <Button
            fullWidth
            size="lg"
            className="rounded-full"
            disabled={!selectedScope}
            onClick={() => {
              if (!selectedScope) return;
              setAdvancedAudience({
                path: selectedScope.path,
                levels: advancedLevels,
                label: summarizeAudience(selectedScope, advancedLevels, viewer.universityName),
              });
              setAdvancedOpen(false);
            }}
          >
            Use this audience
          </Button>
        }
      >
        <div className="space-y-4 pb-2">
          <div>
            <TextField
              id="scope-search"
              label="Scope"
              value={scopeSearch}
              onChange={(event) => setScopeSearch(event.target.value)}
              placeholder="Search colleges, faculties and departments"
            />
            <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {(advancedScopes ?? [])
                .filter((scope) => scope.label.toLowerCase().includes(scopeSearch.trim().toLowerCase()))
                .map((scope) => {
                  const selected = scopeId === scope.id;
                  return (
                    <button
                      key={scope.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setScopeId(scope.id);
                        setAdvancedLevels([]);
                      }}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-button border px-3 text-left text-small",
                        selected ? "border-accent/40 bg-accent-soft font-semibold" : "border-border bg-surface hover:bg-surface-2",
                      )}
                    >
                      <span className="min-w-0 truncate">{scope.label}</span>
                      <span className="shrink-0 text-tiny uppercase tracking-wide text-fg-subtle">{scope.layer}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <p className="text-small font-medium text-fg-muted">Levels</p>
              <Chip onClick={() => setAdvancedLevels([viewer.level])}>My level ({viewer.level})</Chip>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Chip selected={advancedLevels.length === 0} onClick={() => setAdvancedLevels([])}>
                All levels
              </Chip>
              {(selectedScope?.levels ?? []).map((level) => {
                const selected = advancedLevels.includes(level);
                return (
                  <Chip
                    key={level}
                    selected={selected}
                    onClick={() =>
                      setAdvancedLevels((current) =>
                        current.includes(level) ? current.filter((value) => value !== level) : [...current, level].sort((a, b) => a - b),
                      )
                    }
                  >
                    {level}
                  </Chip>
                );
              })}
            </div>
          </div>

          <div className="rounded-[12px] border border-border bg-surface-2 px-3 py-2.5">
            <p className="text-small font-semibold text-fg">
              {summarizeAudience(selectedScope, advancedLevels, viewer.universityName)}
            </p>
            <p className="mt-0.5 text-tiny text-fg-muted">
              {reach === null ? "Estimating reach…" : `About ${reach.toLocaleString()} verified students will see this`}
            </p>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}

