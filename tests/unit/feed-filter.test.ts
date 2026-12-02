import { describe, expect, it } from "vitest";
import { FEED_FILTERS, parseFeedFilter } from "@/lib/domain/posts";

describe("feed filter parsing", () => {
  it("keeps Communities as Communities instead of widening it to All", () => {
    expect(parseFeedFilter("communities")).toBe("communities");
    expect(parseFeedFilter("public")).toBe("public");
  });

  it("accepts every chip and rejects unknown or missing values", () => {
    for (const filter of FEED_FILTERS) expect(parseFeedFilter(filter)).toBe(filter);
    expect(parseFeedFilter("university")).toBe("all");
    expect(parseFeedFilter("")).toBe("all");
    expect(parseFeedFilter(null)).toBe("all");
  });
});
