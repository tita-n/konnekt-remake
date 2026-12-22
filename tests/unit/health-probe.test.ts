import { describe, expect, it, vi } from "vitest";
import { probeWithin } from "@/lib/observability/health-probe";

describe("health probes", () => {
  it("returns the probe value when it completes in time", async () => {
    await expect(probeWithin(async () => true, false)).resolves.toBe(true);
  });

  it("returns the fallback when the probe fails", async () => {
    await expect(
      probeWithin(async () => {
        throw new Error("down");
      }, false),
    ).resolves.toBe(false);
  });

  it("returns the fallback instead of hanging past the timeout", async () => {
    vi.useFakeTimers();
    try {
      const pending = probeWithin(
        () => new Promise<boolean>(() => undefined),
        false,
        50,
      );
      await vi.advanceTimersByTimeAsync(50);
      await expect(pending).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
