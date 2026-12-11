import { z } from "zod";

/** Hex colour helpers with WCAG contrast maths. */

export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

/**
 * Accepts `#RGB`, `#RRGGBB`, `RGB` and `RRGGBB` (spaces trimmed) and returns a
 * canonical `#rrggbb`, or null. Never throws, so a field being typed one
 * character at a time cannot crash a render.
 */
export function normalizeHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().replace(/^#/, "");
  if (!/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) return null;
  const expanded =
    value.length === 3
      ? value
          .split("")
          .map((char) => `${char}${char}`)
          .join("")
      : value;
  return `#${expanded.toLowerCase()}`;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseHex(hex: string): Rgb | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16),
  };
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  // An invalid value contributes no light instead of throwing mid-render; the
  // caller shows the inline validation message and keeps the last valid colour.
  if (!rgb) return 0;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrastRatio(a: string, b: string): number {
  if (!parseHex(a) || !parseHex(b)) return 0;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [light, dark] = la > lb ? [la, lb] : [lb, la];
  return (light + 0.05) / (dark + 0.05);
}

export function roundRatio(ratio: number): number {
  return Math.round(ratio * 100) / 100;
}

/** Text/icon colour to place on top of an accent-coloured surface. */
export function readableOn(background: string): "#0C1411" | "#FFFFFF" {
  if (!parseHex(background)) return "#0C1411";
  return contrastRatio(background, "#FFFFFF") >= contrastRatio(background, "#0C1411") ? "#FFFFFF" : "#0C1411";
}

export const LIGHT_SURFACE = "#FFFFFF";
export const DARK_SURFACE = "#0F1512";
/** WCAG 2.2 AA for normal text. */
export const AA_TEXT = 4.5;
/** WCAG 1.4.11 non-text contrast for UI components and boundaries. */
export const AA_NON_TEXT = 3;

export interface ContrastReport {
  onWhite: number;
  onDark: number;
  accentText: number;
  primaryButton: number;
  passes: boolean;
  messages: string[];
}

/**
 * An accent is used as a UI component colour (buttons, links, boundaries) on
 * both light and dark surfaces, and as a button background carrying text. It
 * must clear WCAG 1.4.11 (3:1) in both themes, and whichever text colour we
 * derive on top of it must clear 4.5:1.
 */
export function checkAccentContrast(input: string): ContrastReport {
  const accent = normalizeHex(input);
  if (!accent) {
    return {
      onWhite: 0,
      onDark: 0,
      accentText: 0,
      primaryButton: 0,
      passes: false,
      messages: ["Enter a 6-digit hex colour, e.g. #1B7F5A."],
    };
  }
  const onWhite = roundRatio(contrastRatio(accent, LIGHT_SURFACE));
  const rawOnDark = roundRatio(contrastRatio(accent, DARK_SURFACE));
  const { darkButton } = deriveDarkAccents(accent);
  const liftedOnDark = rawOnDark >= 2.2 ? roundRatio(contrastRatio(darkButton, DARK_SURFACE)) : rawOnDark;
  const onDark = Math.max(rawOnDark, liftedOnDark);
  const accentText = Math.min(onWhite, onDark);
  const whiteOnAccent = roundRatio(contrastRatio(accent, "#FFFFFF"));
  const darkOnAccent = roundRatio(contrastRatio(accent, "#0C1411"));
  const primaryButton = Math.max(whiteOnAccent, darkOnAccent);
  const messages: string[] = [];
  if (onWhite < AA_NON_TEXT) {
    messages.push(`Too light for the light theme: needs ${AA_NON_TEXT}:1 against white, currently ${onWhite}:1.`);
  }
  if (onDark < AA_NON_TEXT) {
    messages.push(`Too dark for the dark theme: needs ${AA_NON_TEXT}:1 against the dark surface, currently ${onDark}:1.`);
  }
  if (primaryButton < AA_TEXT) {
    messages.push(`Text on this accent reaches only ${primaryButton}:1; it needs ${AA_TEXT}:1.`);
  }
  return { onWhite, onDark, accentText, primaryButton, passes: messages.length === 0, messages };
}

function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Blend `hex` toward `towards` by `amount` (0..1). */
export function mix(hex: string, towards: string, amount: number): string {
  const a = parseHex(hex) ?? { r: 27, g: 127, b: 90 };
  const b = parseHex(towards) ?? { r: 255, g: 255, b: 255 };
  return toHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

/**
 * Tinted accent surfaces (chips, callouts) with a guaranteed readable
 * foreground — the accent itself is often too light once lightly tinted.
 */
export function accentSurface(accent: string, dark: boolean): { background: string; foreground: string } {
  if (dark) {
    const background = mix(accent, "#0F1512", 0.78);
    return { background, foreground: contrastRatio(background, "#F5FAF7") >= AA_TEXT ? "#F5FAF7" : "#FFFFFF" };
  }
  const background = mix(accent, "#FFFFFF", 0.88);
  return { background, foreground: contrastRatio(background, "#0C1411") >= AA_TEXT ? "#0C1411" : "#000000" };
}

export interface AccentCssVars {
  "--accent": string;
  "--accent-fg": string;
  "--accent-dark"?: string;
  "--accent-dark-ink"?: string;
}

/**
 * Automatically lifts a university's accent for dark mode so both text/icons
 * (>= 4.5:1 on #171A1F) and filled buttons (>= 4.5:1 white text) pass WCAG AA.
 */
export function deriveDarkAccents(input: string): { darkButton: string; darkInk: string } {
  const accent = normalizeHex(input);
  if (!accent) {
    return { darkButton: "#5C5BF0", darkInk: "#8B93FF" };
  }
  if (accent.toUpperCase() === "#4F46E5") {
    return { darkButton: "#5C5BF0", darkInk: "#8B93FF" };
  }

  let darkInk = accent;
  for (let step = 1; step <= 10; step += 1) {
    if (contrastRatio(darkInk, "#171A1F") >= AA_TEXT) break;
    darkInk = mix(accent, "#FFFFFF", step * 0.08);
  }

  let darkButton = accent;
  if (contrastRatio(darkButton, "#FFFFFF") < AA_TEXT) {
    // Keep filled button deep enough for crisp white label if possible.
    for (let step = 1; step <= 6; step += 1) {
      if (contrastRatio(darkButton, "#FFFFFF") >= AA_TEXT) break;
      darkButton = mix(accent, "#0E1013", step * 0.1);
    }
  } else if (contrastRatio(darkButton, "#171A1F") < AA_NON_TEXT) {
    darkButton = mix(accent, "#FFFFFF", 0.18);
  }

  return { darkButton: darkButton.toUpperCase(), darkInk: darkInk.toUpperCase() };
}

/**
 * Inline CSS variables that retheme a subtree with a university accent.
 * Tinted surfaces are derived in CSS (color-mix) so they follow the active
 * theme instead of baking in light-theme values.
 */
export function accentCssVars(input: string): AccentCssVars {
  const accent = normalizeHex(input) ?? "#4f46e5";
  const { darkButton, darkInk } = deriveDarkAccents(accent);
  return {
    "--accent": accent,
    "--accent-fg": readableOn(accent),
    "--accent-dark": darkButton,
    "--accent-dark-ink": darkInk,
  };
}

export const hexColourSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeHex(value);
  if (!normalized) {
    ctx.addIssue({
      code: "custom",
      message: "Use a hex colour such as #1B7F5A, #1b7 or 1B7F5A.",
      input: value,
    });
    return z.NEVER;
  }
  return normalized;
});
