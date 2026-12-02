import { describe, expect, it } from "vitest";
import { REVIEW_HINT_MIN_SAMPLE, reviewTimeHint } from "@/lib/services/universities";
import { campusCookieOptions, validCampusSlug, LAST_CAMPUS_MAX_AGE } from "@/lib/auth/campus-cookie";

describe("public university review hint", () => {
  it("is absent below the minimum sample", () => {
    expect(reviewTimeHint(new Array(REVIEW_HINT_MIN_SAMPLE - 1).fill(60_000))).toBeNull();
  });

  it("buckets the median over the last 30 days", () => {
    const hours = (count: number, value: number) => new Array(count).fill(value);
    expect(reviewTimeHint(hours(10, 2 * 60 * 60 * 1000))).toBe("within a few hours");
    expect(reviewTimeHint([...hours(5, 2 * 60 * 60 * 1000), ...hours(5, 18 * 60 * 60 * 1000)])).toBe("within a day");
    expect(reviewTimeHint(hours(10, 2 * 24 * 60 * 60 * 1000))).toBe("within 2 to 3 days");
  });
});

describe("last-campus cookie", () => {
  it("accepts only slug-shaped values and a one-year cookie", () => {
    expect(validCampusSlug("nova-university")).toBe("nova-university");
    expect(validCampusSlug("Nova University")).toBeNull();
    expect(validCampusSlug("../etc/passwd")).toBeNull();
    expect(validCampusSlug("")).toBeNull();
    expect(LAST_CAMPUS_MAX_AGE).toBe(365 * 24 * 60 * 60);
    expect(campusCookieOptions()).toMatchObject({ httpOnly: false, sameSite: "lax", path: "/" });
  });
});
