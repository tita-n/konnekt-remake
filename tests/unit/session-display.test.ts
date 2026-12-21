import { describe, expect, it } from "vitest";
import { sessionActivityLabel } from "@/lib/domain/session-display";

const NOW = new Date("2026-12-21T12:00:00.000Z");

describe("session activity label", () => {
  it("never says a future expiry is just now", () => {
    const label = sessionActivityLabel(
      new Date(NOW.getTime() - 20_000),
      new Date(NOW.getTime() + 29 * 86_400_000),
      NOW,
    );
    expect(label).toBe("Active now · expires in 29 days");
    expect(label).not.toContain("just now");
  });

  it("formats minutes, hours, under a minute and expired", () => {
    expect(sessionActivityLabel(new Date(NOW.getTime() - 5 * 60_000), new Date(NOW.getTime() + 3 * 3_600_000), NOW))
      .toBe("Active 5m ago · expires in 3h");
    expect(sessionActivityLabel(new Date(NOW.getTime() - 90_000), new Date(NOW.getTime() + 30_000), NOW))
      .toBe("Active 1m ago · expires in under a minute");
    expect(sessionActivityLabel(new Date(NOW.getTime() - 2 * 3_600_000), new Date(NOW.getTime() - 1000), NOW))
      .toBe("Active 2h ago · expired");
  });
});
