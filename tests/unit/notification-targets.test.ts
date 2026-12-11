import { describe, expect, it } from "vitest";
import { hrefFor } from "@/lib/notifications/center";
import { notificationTargetUrl } from "@/lib/notifications/catalog";

describe("notification targets", () => {
  it("maps every stored target type to an in-app route", () => {
    expect(hrefFor("Post", "p1")).toBe("/p/p1");
    expect(hrefFor("Profile", "u1")).toBe("/profile/u1");
    expect(hrefFor("Conversation", "c1")).toBe("/inbox/c1");
    expect(hrefFor("Event", "e1")).toBe("/events/e1");
    expect(hrefFor("Community", "swe")).toBe("/c/swe");
    expect(hrefFor("Announcement", "a1")).toBe("/official/a/a1");
  });

  it("never invents an external or protocol-relative link", () => {
    for (const [type, id] of Object.entries({
      Post: "p1",
      Profile: "u1",
      Conversation: "c1",
      Event: "e1",
      Community: "swe",
      Announcement: "a1",
      Status: "s1",
      Unknown: "x",
    })) {
      const href = notificationTargetUrl(type, id);
      expect(href.startsWith("/")).toBe(true);
      expect(href.startsWith("//")).toBe(false);
    }
    expect(hrefFor("Unknown", "x")).toBe("/notifications");
  });
});
