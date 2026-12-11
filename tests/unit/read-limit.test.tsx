// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError, apiGet } from "@/lib/posts/client";
import { retryAfterFromError } from "@/lib/read-limit";
import { RateLimitedState } from "@/components/ui/rate-limited";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("read rate-limit errors", () => {
  it("reads Retry-After from a service or browser rejection", () => {
    expect(retryAfterFromError({ status: 429, retryAfter: 17 })).toBe(17);
    expect(retryAfterFromError({ status: 429, retryAfter: "4.2" })).toBe(5);
    expect(retryAfterFromError({ status: 429 })).toBe(60);
    expect(retryAfterFromError({ status: 500, retryAfter: 10 })).toBeNull();
    expect(retryAfterFromError(null)).toBeNull();
  });

  it("surfaces the Retry-After header as ApiError.retryAfter", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: "Slow down for a moment." }), {
          status: 429,
          headers: { "Retry-After": "12", "Content-Type": "application/json" },
        }),
      ),
    );
    await expect(apiGet("/api/people/search")).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
      retryAfter: 12,
    } satisfies Partial<ApiError>);
  });
});

describe("RateLimitedState", () => {
  it("shows the Retry-After countdown and retries when it reaches zero", async () => {
    vi.useFakeTimers();
    const onRetry = vi.fn();
    render(<RateLimitedState retryAfter={2} title="People search is pausing" onRetry={onRetry} />);

    expect(screen.getByRole("heading", { name: "People search is pausing" })).toBeTruthy();
    expect(screen.getByText("Try again in 2 seconds.")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Try again in 2s" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    const ready = screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement;
    expect(ready.disabled).toBe(false);
    fireEvent.click(ready);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
