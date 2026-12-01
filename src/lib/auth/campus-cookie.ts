export const LAST_CAMPUS_COOKIE = "konnekt_last_campus";
export const LAST_CAMPUS_MAX_AGE = 365 * 24 * 60 * 60;

export function campusCookieOptions() {
  return {
    // Readable so the campus picker can remember the slug before sign-in.
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: LAST_CAMPUS_MAX_AGE,
  };
}

export function validCampusSlug(value: string | null | undefined): string | null {
  return value && /^[a-z0-9-]{1,80}$/.test(value) ? value : null;
}
