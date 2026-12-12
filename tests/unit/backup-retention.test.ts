import { describe, expect, it } from "vitest";
// @ts-expect-error - plain ESM helper has no TypeScript declarations
import { selectExpired } from "../../scripts/backup-retention.mjs";

function daily(day: string) {
  return `daily/konnekt-${day}.dump.age`;
}
function weekly(week: string) {
  return `weekly/konnekt-${week}.dump.age`;
}

describe("backup retention", () => {
  it("keeps the newest 7 daily and 4 weekly objects", () => {
    const Contents = [
      ...["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"].map(
        (day) => ({ Key: daily(day) }),
      ),
      ...["2026-W44", "2026-W45", "2026-W46", "2026-W47", "2026-W48", "2026-W49"].map((week) => ({ Key: weekly(week) })),
      { Key: "notes/keep-me.txt" },
    ];
    expect(selectExpired({ Contents })).toEqual([
      daily("2026-12-02"),
      daily("2026-12-01"),
      weekly("2026-W45"),
      weekly("2026-W44"),
    ]);
  });

  it("accepts a custom window and never deletes unrelated keys", () => {
    const expired = selectExpired(
      { Contents: [{ Key: daily("2026-12-11") }, { Key: daily("2026-12-12") }, { Key: "daily/other.dump" }] },
      { dailyKeep: 0, weeklyKeep: 0 },
    );
    expect(expired).toEqual([daily("2026-12-12"), daily("2026-12-11")]);
  });

  it("is safe with an empty or malformed listing", () => {
    expect(selectExpired({})).toEqual([]);
    expect(selectExpired(null)).toEqual([]);
    expect(selectExpired({ Contents: [{ Key: null }] })).toEqual([]);
  });
});
