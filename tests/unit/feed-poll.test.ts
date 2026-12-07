import { describe, expect, it } from "vitest";
import {
  FEED_POLL_BASE_MS,
  FEED_POLL_MAX_MS,
  feedPollAllowed,
  nextFeedPollDelay,
} from "@/lib/posts/feed-poll";

describe("Pulse new-post poll", () => {
  it("runs only when the feed is visible, focused, online and not in Data saver", () => {
    expect(feedPollAllowed({ visible: true, focused: true, online: true, dataSaver: false })).toBe(true);
    expect(feedPollAllowed({ visible: false, focused: true, online: true, dataSaver: false })).toBe(false);
    expect(feedPollAllowed({ visible: true, focused: false, online: true, dataSaver: false })).toBe(false);
    expect(feedPollAllowed({ visible: true, focused: true, online: false, dataSaver: false })).toBe(false);
    expect(feedPollAllowed({ visible: true, focused: true, online: true, dataSaver: true })).toBe(false);
  });

  it("doubles failed polls up to five minutes and resets on success", () => {
    let delay = FEED_POLL_BASE_MS;
    delay = nextFeedPollDelay(delay, "failed");
    expect(delay).toBe(90_000);
    delay = nextFeedPollDelay(delay, "failed");
    expect(delay).toBe(180_000);
    delay = nextFeedPollDelay(delay, "failed");
    expect(delay).toBe(300_000);
    delay = nextFeedPollDelay(delay, "failed");
    expect(delay).toBe(FEED_POLL_MAX_MS);
    expect(nextFeedPollDelay(delay, "ok")).toBe(FEED_POLL_BASE_MS);
  });
});
