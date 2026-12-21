import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EventsHub } from "@/components/events/events-hub";
import type { EventListResult } from "@/lib/services/events";

const emptyFeed: EventListResult = {
  events: [],
  viewer: {},
  nextCursor: null,
  happeningNow: [],
  range: null,
};

function renderHub(canCreate: boolean) {
  return renderToStaticMarkup(
    <EventsHub
      initial={emptyFeed}
      scopeVersion="v1"
      timezone="Africa/Lagos"
      canCreate={canCreate}
      viewerId="viewer-1"
      universityId="university-1"
    />,
  );
}

describe("empty Events hub", () => {
  it("invites an eligible student to be the first and offers Create event", () => {
    const html = renderHub(true);
    expect(html).toContain("Be the first");
    expect(html).toContain("No events exist on your campus yet.");
    expect(html).toContain('href="/events/new"');
    expect(html).toContain("Create event");
  });

  it("explains the empty state and the unlock time without offering creation to a new account", () => {
    const html = renderHub(false);
    expect(html).toContain("Be the first");
    expect(html).toContain("New events will appear here");
    expect(html).not.toContain('href="/events/new"');
  });
});
