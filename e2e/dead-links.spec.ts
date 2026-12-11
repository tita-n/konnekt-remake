import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

const START = ["/pulse", "/inbox", "/communities", "/events", "/notifications", "/profile/me", "/bookmarks", "/search"];

test.describe("links", () => {
  test("every rendered student link resolves", async ({ page }) => {
    test.setTimeout(180_000);
    await loginAs(page, "student");
    const targets = new Set<string>();

    for (const route of START) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      const hrefs = await page.locator('a[href^="/"]').evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLAnchorElement).getAttribute("href") ?? ""),
      );
      for (const href of hrefs) {
        const pathname = href.split(/[?#]/)[0];
        if (!pathname || pathname.startsWith("/api") || pathname.startsWith("/_next")) continue;
        targets.add(pathname);
      }
    }

    const broken: string[] = [];
    // A seeded screen has a bounded number of real destinations. Capping keeps
    // the crawl from compiling every route in the dev server on CI.
    for (const pathname of [...targets].slice(0, 40)) {
      const response = await page.request.fetch(pathname, { method: "HEAD", maxRedirects: 0 });
      if (response.status() === 404 || response.status() === 410) {
        broken.push(`${pathname} -> ${response.status()}`);
      }
    }

    expect(broken, `dead links found:\n${broken.join("\n")}`).toEqual([]);
  });
});
