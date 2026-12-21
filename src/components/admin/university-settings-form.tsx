"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, Bell, Check, ImagePlus, Loader2, Search, ShieldCheck } from "lucide-react";
import { universitySettingsAction } from "@/app/admin/actions";
import { emptyFormState } from "@/lib/action-state";
import { accentCssVars, checkAccentContrast, normalizeHex, readableOn } from "@/lib/domain/color";
import { UniversityShieldMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import type { UniversitySettings } from "@/lib/services/admin";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1] ?? "") : null;
}

export function UniversitySettingsForm({ settings }: { settings: UniversitySettings }) {
  const [state, formAction, pending] = useActionState(universitySettingsAction, emptyFormState);
  const initialAccent = normalizeHex(settings.accentColor) ?? "#4f46e5";
  const [accentInput, setAccentInput] = useState(settings.accentColor);
  const [accent, setAccent] = useState(initialAccent);
  const [accentError, setAccentError] = useState<string | null>(null);
  const accentTimer = useRef<number | null>(null);
  const [shortName, setShortName] = useState(settings.shortName);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl);
  const [previewTheme, setPreviewTheme] = useState<"light" | "dark">("light");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pattern, setPattern] = useState(settings.matricPattern);
  const [matricProbe, setMatricProbe] = useState("");
  const contrast = checkAccentContrast(accent);
  const previewVars = accentCssVars(accent) as React.CSSProperties;

  useEffect(() => () => {
    if (accentTimer.current) window.clearTimeout(accentTimer.current);
  }, []);

  /**
   * Typing a hex value one character at a time must never reach the colour
   * maths. Keep the last valid accent for every derived style, show an inline
   * message while the draft is invalid, and only commit a valid draft after a
   * short debounce.
   */
  const changeAccent = (value: string) => {
    setAccentInput(value);
    if (accentTimer.current) window.clearTimeout(accentTimer.current);
    accentTimer.current = window.setTimeout(() => {
      const normalized = normalizeHex(value);
      if (normalized) {
        setAccent(normalized);
        setAccentError(null);
      } else {
        setAccentError("Enter a hex colour such as #1B7F5A, #1b7 or 1B7F5A. The preview keeps the last valid colour.");
      }
    }, 150);
  };

  let patternValid = true;
  let probeMatches = false;
  try {
    const regex = new RegExp(pattern);
    probeMatches = regex.test(matricProbe);
  } catch {
    patternValid = false;
  }

  const uploadLogo = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const csrf = readCookie("konnekt_csrf");
      const response = await fetch("/api/admin/university/logo", {
        method: "POST",
        body,
        headers: csrf ? { "x-konnekt-csrf": csrf } : undefined,
      });
      const payload = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !payload.url) throw new Error(payload.error ?? "Upload failed.");
      setLogoUrl(payload.url);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <form action={formAction} className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-4">
        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Identity</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="uni-name" className="mb-1 block text-small font-semibold text-fg">University name</label>
              <input id="uni-name" name="name" defaultValue={settings.name} required maxLength={120} className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small" />
            </div>
            <div>
              <label htmlFor="uni-short" className="mb-1 block text-small font-semibold text-fg">Short name</label>
              <input
                id="uni-short"
                name="shortName"
                value={shortName}
                onChange={(event) => setShortName(event.target.value)}
                required
                maxLength={24}
                className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small text-fg"
              />
            </div>
            <div>
              <label htmlFor="uni-accent" className="mb-1 block text-small font-semibold text-fg">Accent colour</label>
              <div className="flex gap-2">
                <input
                  id="uni-accent"
                  name="accentColor"
                  value={accentInput}
                  onChange={(event) => changeAccent(event.target.value)}
                  onBlur={() => {
                    const normalized = normalizeHex(accentInput);
                    if (normalized) {
                      setAccent(normalized);
                      setAccentInput(normalized);
                      setAccentError(null);
                    }
                  }}
                  required
                  pattern="^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$"
                  aria-invalid={Boolean(accentError)}
                  aria-describedby={accentError ? "uni-accent-error" : undefined}
                  className="h-11 min-w-0 flex-1 rounded-input border border-border bg-surface px-3 font-mono text-small"
                />
                <input
                  type="color"
                  value={accent}
                  onChange={(event) => {
                    if (accentTimer.current) window.clearTimeout(accentTimer.current);
                    setAccentInput(event.target.value);
                    setAccent(event.target.value);
                    setAccentError(null);
                  }}
                  aria-label="Pick accent colour"
                  className="h-11 w-12 cursor-pointer rounded-input border border-border bg-surface p-1"
                />
              </div>
              {accentError ? (
                <p id="uni-accent-error" role="status" className="mt-1 text-[0.6875rem] text-danger">
                  {accentError}
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-3">
            <p className="mb-1 text-small font-semibold text-fg">Contrast check</p>
            <div className="rounded-input border border-border bg-surface-2 p-2.5">
              <div className="flex flex-wrap gap-2 text-[0.75rem]">
                <span className="rounded-chip bg-surface px-2 py-1">On white {contrast.onWhite}:1</span>
                <span className="rounded-chip bg-surface px-2 py-1">On dark {contrast.onDark}:1</span>
                <span className="rounded-chip bg-surface px-2 py-1">Text on accent {contrast.primaryButton}:1</span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="rounded-button px-3 py-1.5 text-[0.75rem] font-bold" style={{ background: accent, color: readableOn(accent) }}>
                  Preview button
                </span>
                {contrast.passes ? (
                  <span className="flex items-center gap-1 text-[0.75rem] font-semibold text-success">
                    <Check aria-hidden="true" className="size-3.5" /> Passes WCAG AA
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[0.75rem] font-semibold text-danger">
                    <AlertCircle aria-hidden="true" className="size-3.5" /> Fix the contrast
                  </span>
                )}
              </div>
              {!contrast.passes ? (
                <ul className="mt-1.5 space-y-0.5 text-[0.6875rem] text-fg-muted">
                  {contrast.messages.map((message) => <li key={message}>{message}</li>)}
                </ul>
              ) : null}
            </div>
          </div>

          <div className="mt-4">
            <p className="mb-1 text-small font-semibold text-fg">Logo</p>
            <div className="flex items-center gap-3">
              <span className="flex size-14 items-center justify-center overflow-hidden rounded-[14px] border border-border bg-surface-2">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="Current university logo" className="size-full object-contain" />
                ) : (
                  <ImagePlus aria-hidden="true" className="size-5 text-fg-subtle" />
                )}
              </span>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-button border border-border px-3 py-2 text-small font-semibold text-fg hover:bg-surface-2">
                {uploading ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <ImagePlus aria-hidden="true" className="size-4" />}
                {logoUrl ? "Replace logo" : "Upload logo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadLogo(file);
                  }}
                />
              </label>
              {logoUrl ? (
                <button
                  type="button"
                  onClick={() => setLogoUrl(null)}
                  className="text-small font-semibold text-danger hover:underline"
                >
                  Remove
                </button>
              ) : null}
            </div>
            <input type="hidden" name="logoUrl" value={logoUrl ?? ""} />
            {uploadError ? <p role="alert" className="mt-1 text-small text-danger">{uploadError}</p> : null}
          </div>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">New-account creation wait</h2>
          <p className="mt-1 text-small text-fg-muted">
            Keep new accounts from creating communities and events until they have settled in. 0 turns the wait off; the
            maximum is 72 hours.
          </p>
          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="uni-wait-hours" className="mb-1 block text-small font-semibold text-fg">
                Wait before creating (hours)
              </label>
              <input
                id="uni-wait-hours"
                name="newAccountWaitHours"
                type="number"
                min={0}
                max={72}
                step={1}
                required
                defaultValue={settings.newAccountWaitHours}
                className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small"
              />
              <p className="mt-1 text-[0.75rem] text-fg-subtle">Default 24. Set 0 to let new students create immediately.</p>
            </div>
            <label className="flex items-start justify-between gap-4 rounded-input border border-border px-3 py-2">
              <span>
                <span className="block text-small font-semibold text-fg">Exempt staff and reviewer-verified accounts</span>
                <span className="block text-[0.75rem] text-fg-muted">
                  Officers, moderators, reviewers, university admins, official-account staff and accounts approved through ID
                  or vouch review skip the wait.
                </span>
              </span>
              <input
                type="checkbox"
                name="exemptStaff"
                defaultChecked={settings.exemptStaff}
                className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
              />
            </label>
          </div>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Verification</h2>
          <div className="mt-3 space-y-3">
            <label className="flex items-start justify-between gap-4">
              <span>
                <span className="block text-small font-semibold text-fg">Student email</span>
                <span className="block text-[0.75rem] text-fg-muted">
                  Always on when domains are configured. Add your student email domains below.
                </span>
              </span>
              <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent-ink" />
            </label>
            <div>
              <label htmlFor="uni-domains" className="mb-1 block text-small font-semibold text-fg">Student email domains</label>
              <input
                id="uni-domains"
                name="studentEmailDomains"
                defaultValue={settings.studentEmailDomains.join(", ")}
                placeholder="student.nova.edu.ng, nova.edu.ng"
                className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small text-fg"
              />
              <p className="mt-1 text-[0.75rem] text-fg-subtle">Comma or space separated. Only these addresses can auto-verify.</p>
            </div>
            <label className="flex items-center justify-between gap-4 rounded-input border border-border px-3 py-2">
              <span>
                <span className="block text-small font-semibold text-fg">ID card review</span>
                <span className="block text-[0.75rem] text-fg-muted">Manual review with a private image.</span>
              </span>
              <input type="checkbox" name="idCardEnabled" defaultChecked={settings.idCardEnabled} className="size-4 accent-[var(--accent)]" />
            </label>
            <label className="flex items-center justify-between gap-4 rounded-input border border-border px-3 py-2">
              <span>
                <span className="block text-small font-semibold text-fg">Vouching</span>
                <span className="block text-[0.75rem] text-fg-muted">Let reviewers vouch for students they know.</span>
              </span>
              <input type="checkbox" name="vouchingEnabled" defaultChecked={settings.vouchingEnabled} className="size-4 accent-[var(--accent)]" />
            </label>
            <div>
              <label htmlFor="uni-policy" className="mb-1 block text-small font-semibold text-fg">Policy version</label>
              <input
                id="uni-policy"
                name="policyVersion"
                defaultValue={settings.policyVersion}
                required
                pattern="\d{4}-\d{2}-\d{2}"
                placeholder="2026-12-10"
                className="h-11 w-full rounded-input border border-border bg-surface px-3 font-mono text-small"
              />
              <p className="mt-1 text-[0.75rem] text-fg-muted">
                Bump this only when the legal text has changed. Every student on this campus is asked to accept the new
                version once, and the accepted version is recorded.
              </p>
            </div>
            <div>
              <label htmlFor="uni-pattern" className="mb-1 block text-small font-semibold text-fg">Matric number pattern</label>
              <input
                id="uni-pattern"
                name="matricPattern"
                value={pattern}
                onChange={(event) => setPattern(event.target.value)}
                required
                className="h-11 w-full rounded-input border border-border bg-surface px-3 font-mono text-[0.75rem]"
              />
              <div className="mt-2 flex items-center gap-2">
                <input
                  aria-label="Test a matric number"
                  value={matricProbe}
                  onChange={(event) => setMatricProbe(event.target.value)}
                  placeholder="Test a matric number"
                  className="h-11 min-w-0 flex-1 rounded-input border border-border bg-surface px-3 font-mono text-[0.75rem]"
                />
                <span className={`text-[0.75rem] font-semibold ${!patternValid ? "text-danger" : probeMatches ? "text-success" : "text-fg-subtle"}`}>
                  {!patternValid ? "Invalid regex" : !matricProbe ? "Try a real one" : probeMatches ? "Matches" : "No match"}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="space-y-4">
        <section className="rounded-card border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-h3 text-fg">Mobile branding preview</h2>
            <div className="inline-flex rounded-chip border border-border bg-surface-2 p-0.5 text-tiny font-semibold">
              <button
                type="button"
                onClick={() => setPreviewTheme("light")}
                className={`min-h-11 min-w-11 rounded-chip px-2.5 py-1 transition ${previewTheme === "light" ? "bg-surface text-fg" : "text-fg-muted"}`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setPreviewTheme("dark")}
                className={`min-h-11 min-w-11 rounded-chip px-2.5 py-1 transition ${previewTheme === "dark" ? "bg-surface text-fg" : "text-fg-muted"}`}
              >
                Dark
              </button>
            </div>
          </div>
          <div
            data-theme={previewTheme}
            style={previewVars}
            className="mt-3 overflow-hidden rounded-[14px] border border-border bg-bg text-fg"
          >
            <div className="flex h-12 items-center justify-between border-b border-border bg-surface px-3">
              <div className="flex items-center gap-2">
                <UniversityShieldMark logoUrl={logoUrl} shortName={shortName} className="size-6" />
                <span className="font-display text-small font-bold">{shortName || "Uni"}</span>
              </div>
              <div className="flex items-center gap-2 text-fg-muted">
                <Search aria-hidden="true" className="size-4" />
                <Bell aria-hidden="true" className="size-4" />
              </div>
            </div>
            <div className="space-y-2.5 p-3">
              <div className="flex items-center gap-2">
                <span className="rounded-chip bg-accent px-3 py-1 text-tiny font-semibold text-accent-fg">
                  All posts
                </span>
                <span className="rounded-chip border border-border bg-surface px-3 py-1 text-tiny font-medium text-fg-muted">
                  My Level
                </span>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <span className="inline-flex h-9 flex-1 items-center justify-center rounded-button bg-accent px-3 text-tiny font-semibold text-accent-fg">
                  Primary button
                </span>
                <span className="inline-flex h-9 flex-1 items-center justify-center rounded-button border border-accent px-3 text-tiny font-semibold text-accent-ink">
                  Secondary
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Labels</h2>
          <p className="mt-1 text-small text-fg-muted">Match your university&apos;s language.</p>
          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="label-college" className="mb-1 block text-small font-semibold text-fg">Top layer</label>
              <input id="label-college" name="labelCollege" defaultValue={settings.labels.college} maxLength={24} className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small" />
            </div>
            <div>
              <label htmlFor="label-faculty" className="mb-1 block text-small font-semibold text-fg">Middle layer</label>
              <input id="label-faculty" name="labelFaculty" defaultValue={settings.labels.faculty} maxLength={24} className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small" />
            </div>
            <div>
              <label htmlFor="label-department" className="mb-1 block text-small font-semibold text-fg">Department layer</label>
              <input id="label-department" name="labelDepartment" defaultValue={settings.labels.department} maxLength={24} className="h-11 w-full rounded-input border border-border bg-surface px-3 text-small" />
            </div>
          </div>
        </section>

        <section className="rounded-card border border-border bg-surface p-4">
          <h2 className="text-h3 text-fg">Public page</h2>
          <p className="mt-1 text-small text-fg-muted">Students find this university at</p>
          <p className="mt-2 break-all rounded-input bg-surface-2 px-3 py-2 font-mono text-[0.75rem] text-fg">/signup/{settings.slug}</p>
          <p className="mt-2 text-[0.75rem] text-fg-subtle">The slug is permanent; contact the platform team to change it.</p>
        </section>

        {state.error ? (
          <p role="alert" className="flex items-start gap-2 rounded-input border border-danger/30 bg-danger-soft px-3 py-2 text-small text-danger">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> {state.error}
          </p>
        ) : null}
        {state.ok ? (
          <p role="status" className="min-h-11 flex items-center gap-2 rounded-input border border-success/30 bg-success-soft px-3 py-2 text-small font-semibold text-success">
            <Check aria-hidden="true" className="size-4" /> {state.message}
          </p>
        ) : null}
        <Button type="submit" loading={pending} fullWidth disabled={!contrast.passes || !patternValid || uploading}>
          Save university settings
        </Button>
        <p className="text-center text-[0.6875rem] text-fg-subtle">
          Accent and logo changes apply across the student app immediately.
        </p>
      </div>
    </form>
  );
}
