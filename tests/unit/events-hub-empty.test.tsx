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
  it("says no events exist yet and offers Create event to an eligible student", () => {
    const html = renderHub(true);
    expect(html).toContain("No events yet");
    expect(html).toContain("Nothing has been posted for your campus yet.");
    expect(html).toContain('href="/events/new"');
    expect(html).toContain("Create event");
  });

  it("still explains the empty state without offering creation to a new account", () => {
    const html = renderHub(false);
    expect(html).toContain("No events yet");
    expect(html).toContain("New events will appear here");
    expect(html).not.toContain('href="/events/new"');
  });
});
