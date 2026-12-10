import { describe, expect, it } from "vitest";
import {
  AGGREGATE_PUSH_WINDOW_MS,
  buildPushPayload,
  categoryAllowsInApp,
  categoryAllowsPush,
  collapseTag,
  DAILY_PUSH_CAPS,
  DEFAULT_PREFERENCES,
  insideQuietHours,
  isQuietNow,
  localMinutes,
  MENTION_RECIPIENT_CAP,
  pushLane,
  quietHoursExempt,
  unreadBadge,
} from "@/lib/notifications/catalog";

describe("notification preference matrix", () => {
  it("keeps moderation mandatory even when every switch is off", () => {
    const prefs = { ...DEFAULT_PREFERENCES, repliesMentions: false, newFollowers: false, announcements: false };
    expect(categoryAllowsInApp(prefs, "MODERATION_ACCOUNT")).toBe(true);
    expect(categoryAllowsPush(prefs, "MODERATION_ACCOUNT")).toBe(true);
    expect(categoryAllowsInApp(prefs, "REPLIES_MENTIONS")).toBe(false);
    expect(categoryAllowsPush(prefs, "REPLIES_MENTIONS")).toBe(false);
  });

  it("delivers critical announcements even when the announcement category is off", () => {
    const prefs = { ...DEFAULT_PREFERENCES, announcements: false };
    expect(categoryAllowsInApp(prefs, "ANNOUNCEMENTS")).toBe(false);
    expect(categoryAllowsInApp(prefs, "ANNOUNCEMENTS", true)).toBe(true);
    expect(categoryAllowsPush(prefs, "ANNOUNCEMENTS", true)).toBe(true);
  });

  it("keeps audience posts in-app by default and pushes only per scope", () => {
    expect(categoryAllowsInApp(DEFAULT_PREFERENCES, "AUDIENCE_POSTS")).toBe(true);
    expect(categoryAllowsPush(DEFAULT_PREFERENCES, "AUDIENCE_POSTS")).toBe(false);
    expect(categoryAllowsPush({ ...DEFAULT_PREFERENCES, pushLevel: true }, "AUDIENCE_POSTS")).toBe(true);
  });

  it("gives direct messages the bigger budget and critical items no cap", () => {
    expect(DAILY_PUSH_CAPS.standard).toBe(8);
    expect(DAILY_PUSH_CAPS.direct).toBe(30);
    expect(pushLane("MESSAGE")).toBe("direct");
    expect(pushLane("MESSAGE_REQUEST")).toBe("direct");
    expect(pushLane("REPLY")).toBe("standard");
    expect(pushLane("ANNOUNCEMENT", true)).toBe("critical");
    expect(pushLane("MODERATION_SUSPENSION")).toBe("critical");
  });

  it("caps mention recipients and aggregate pushes", () => {
    expect(MENTION_RECIPIENT_CAP).toBe(10);
    expect(AGGREGATE_PUSH_WINDOW_MS).toBe(30 * 60 * 1000);
  });
});

describe("quiet hours", () => {
  it("handles a window that crosses midnight", () => {
    expect(insideQuietHours(23 * 60, 22 * 60, 7 * 60)).toBe(true);
    expect(insideQuietHours(2 * 60, 22 * 60, 7 * 60)).toBe(true);
    expect(insideQuietHours(7 * 60, 22 * 60, 7 * 60)).toBe(false);
    expect(insideQuietHours(12 * 60, 22 * 60, 7 * 60)).toBe(false);
  });

  it("uses the recipient's university timezone, not the server clock", () => {
    // 06:30 UTC is 07:30 in Lagos (UTC+1), so a 22:00–07:00 window is over.
    const date = new Date("2026-12-10T06:30:00Z");
    expect(localMinutes(date, "Africa/Lagos")).toBe(7 * 60 + 30);
    expect(isQuietNow({ ...DEFAULT_PREFERENCES, quietHoursEnabled: true }, date)).toBe(false);
    const earlier = new Date("2026-12-10T05:30:00Z");
    expect(isQuietNow({ ...DEFAULT_PREFERENCES, quietHoursEnabled: true }, earlier)).toBe(true);
  });

  it("exempts critical, moderation, replies and messages from quiet hours", () => {
    expect(quietHoursExempt("MODERATION_SUSPENSION")).toBe(true);
    expect(quietHoursExempt("ANNOUNCEMENT", true)).toBe(true);
    expect(quietHoursExempt("REPLY")).toBe(true);
    expect(quietHoursExempt("MESSAGE")).toBe(true);
    expect(quietHoursExempt("FOLLOW")).toBe(false);
  });
});

describe("push payload builder", () => {
  it("carries only type, title, target and no preview by default", () => {
    const payload = buildPushPayload({
      kind: "MESSAGE",
      title: "New message from Aisha",
      targetType: "Conversation",
      targetId: "conv_1",
      targetUrl: "/inbox/conv_1",
      showPreviews: false,
      preview: "Meet me at the library",
    });
    expect(payload).toEqual({
      type: "MESSAGE",
      title: "New message from Aisha",
      targetType: "Conversation",
      targetId: "conv_1",
      url: "/inbox/conv_1",
      critical: false,
    });
    expect(JSON.stringify(payload)).not.toContain("library");
  });

  it("includes a preview only when the recipient enabled it", () => {
    const payload = buildPushPayload({
      kind: "MENTION",
      title: "Aisha mentioned you",
      targetType: "Post",
      targetId: "post_1",
      targetUrl: "/p/post_1",
      showPreviews: true,
      preview: "Campus market at 4",
    });
    expect(payload.preview).toBe("Campus market at 4");
  });
});

describe("collapse tags and badges", () => {
  it("collapses per conversation and per event, never across targets", () => {
    expect(
      collapseTag({ kind: "MESSAGE", targetType: "Conversation", targetId: "c1", conversationId: "c1" }),
    ).toBe("konnekt-conversation-c1");
    expect(collapseTag({ kind: "EVENT_UPDATE", targetType: "Event", targetId: "e1", eventId: "e1" })).toBe(
      "konnekt-event-e1",
    );
    expect(collapseTag({ kind: "FOLLOW", targetType: "Profile", targetId: "ada" })).toBe("konnekt-Profile-ada");
  });

  it("keeps the badge short", () => {
    expect(unreadBadge(0)).toBe("");
    expect(unreadBadge(99)).toBe("99");
    expect(unreadBadge(140)).toBe("99+");
  });
});
