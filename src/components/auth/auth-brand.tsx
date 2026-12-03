import { LogoMark, Wordmark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

/**
 * The brand slot for the sign-in / sign-up frames. Two states, decided by data
 * rather than by the screen (docs/UI-CONVENTIONS.md, Direction A):
 *
 * - **no university yet** (Welcome, Find your university, Log in, Forgot and
 *   Reset password, Suspended) → the Konnekt brand, so a platform-level page
 *   never wears a school's colours it has not earned;
 * - **a university is in play** (after `/<slug>` is chosen, or after login) →
 *   that university's logo, short name and accent, falling back to a monogram
 *   tile when `logoUrl` is null. A real `alt` is only used when the mark is the
 *   sole name on screen; here the short name is next to it, so the tile is
 *   decorative and the text carries the accessible name.
 */
export type AuthUniversity = {
  name: string;
  shortName: string;
  logoUrl?: string | null;
  status?: string;
};

/**
 * What the campus record says about itself, in the words the sign-in frame
 * needs. Kept here because the caption is a presentation choice — the data is
 * just `University.status` — and because `e2e/signup.spec.ts` asserts the exact
 * "Campus login" string on `/login?campus=<slug>`. Not a status widget: a
 * WAITLIST campus has to explain itself before a student types a password.
 */
export function campusStatusCaption(status: string | undefined): string | undefined {
  if (status === "ACTIVE") return "Campus login";
  if (status === "WAITLIST") return "Verification is not open yet";
  if (status === "OFF") return "This campus is switched off";
  return undefined;
}

/** Two letters of the short name, ignoring punctuation — "FUPREMT-warri" → "FU". */
function monogram(shortName: string): string {
  const letters = shortName.replace(/[^A-Za-z]/g, "");
  return (letters.slice(0, 2) || shortName.slice(0, 2)).toUpperCase();
}

const TILE = { sm: "size-8 rounded-[10px]", md: "size-10 rounded-[12px]", lg: "size-12 rounded-[13px]" } as const;
const NAME = { sm: "text-[0.8125rem]", md: "text-[0.9375rem]", lg: "text-[1.0625rem]" } as const;

export function AuthBrand({
  university,
  size = "md",
  subtitle,
  caption,
  className,
}: {
  university?: AuthUniversity | null;
  size?: keyof typeof TILE;
  subtitle?: React.ReactNode;
  /** Short state label on the name line — see `campusStatusCaption`. */
  caption?: React.ReactNode;
  className?: string;
}) {
  if (!university) {
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-2.5", className)}>
        <LogoMark className={cn(TILE[size], "shrink-0 text-accent")} />
        <Wordmark className={cn(size === "lg" ? "text-[1.25rem]" : "text-[1.125rem]", "leading-none text-fg")} />
      </span>
    );
  }

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2.5", className)}>
      {university.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={university.logoUrl}
          alt=""
          width={48}
          height={48}
          className={cn(TILE[size], "shrink-0 border border-border bg-surface object-cover")}
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            TILE[size],
            "flex shrink-0 items-center justify-center bg-accent font-display font-bold text-accent-fg",
            size === "lg" ? "text-[0.9375rem]" : "text-small",
          )}
        >
          {monogram(university.shortName)}
        </span>
      )}
      <span className="min-w-0">
        {/* No `shrink-0` on the chip: at 320px the tile, the name and
            "Campus login" do not fit on one line, and a chip that refuses to
            shrink gets clipped to `Campus logi…` while its neighbour truncates
            too. The state label now drops to its own line under the name, which
            keeps both strings whole and is the order a student reads them
            anyway. (The 337px document this route measured in the audit was not
            this row — it was the verification widget's width floor, fixed in
            `turnstile.tsx`.) */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className={cn("min-w-0 truncate font-semibold leading-tight text-fg", NAME[size])}>{university.shortName}</span>
          {caption ? (
            <span className="min-w-0 rounded-chip bg-surface-2 px-2 py-0.5 text-tiny font-semibold text-fg-muted">{caption}</span>
          ) : null}
        </span>
        {subtitle ? <span className="mt-0.5 block truncate text-tiny text-fg-subtle">{subtitle}</span> : null}
      </span>
    </span>
  );
}
