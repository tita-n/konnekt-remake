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
};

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
  className,
}: {
  university?: AuthUniversity | null;
  size?: keyof typeof TILE;
  subtitle?: React.ReactNode;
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
        <span className={cn("block truncate font-semibold leading-tight text-fg", NAME[size])}>{university.shortName}</span>
        {subtitle ? <span className="mt-0.5 block truncate text-tiny text-fg-subtle">{subtitle}</span> : null}
      </span>
    </span>
  );
}
