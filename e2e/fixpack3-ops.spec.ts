import { expect, test } from "@playwright/test";

test.describe("Fix Pack 3 SEO, health and domain readiness", () => {
  test("public crawl and share metadata use the configured origin", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const origin = (process.env.APP_URL ?? baseURL ?? "http://localhost:3101").replace(/\/$/, "");

    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const sitemapText = await sitemap.text();
    expect(sitemapText).toContain(`<loc>${origin}/</loc>`);
    expect(sitemapText).toContain(`<loc>${origin}/legal/terms</loc>`);
    expect(sitemapText).not.toContain("/pulse");

    const robots = await page.request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain(`Sitemap: ${origin}/sitemap.xml`);

    const home = await page.request.get("/");
    const homeHtml = await home.text();
    expect(homeHtml).toContain(`<link rel="canonical" href="${origin}"`);
    expect(homeHtml).toContain("opengraph-image");
    expect(homeHtml).toContain(`property="og:url" content="${origin}"`);

    const socialImage = await page.request.get("/opengraph-image");
    expect(socialImage.status()).toBe(200);
    expect(socialImage.headers()["content-type"]).toContain("image/png");

    const eventPage = await page.request.get("/e/e2e-event-open");
    expect(eventPage.status()).toBe(200);
    const eventHtml = await eventPage.text();
    expect(eventHtml).toContain("/e/e2e-event-open/opengraph-image");
    expect(eventHtml).not.toContain("konnekt.app");
    const eventImage = await page.request.get("/e/e2e-event-open/opengraph-image");
    expect(eventImage.status()).toBe(200);
    expect(eventImage.headers()["content-type"]).toContain("image/png");
  });

  test("health endpoints stay bounded and public payload stays minimal", async ({ page }) => {
    const publicHealth = await page.request.get("/api/health/public");
    expect(publicHealth.status()).toBe(200);
    const publicBody = await publicHealth.json();
    expect(Object.keys(publicBody).sort()).toEqual(["buildId", "status"]);
    expect(publicHealth.headers()["cache-control"]).toBe("no-store");

    const detailed = await page.request.get("/api/health");
    expect(detailed.status()).toBe(200);
    const detailedBody = await detailed.json();
    expect(detailedBody.status).toBe("ok");
    expect(detailedBody.migrationReady).toBe(true);
  });
});
