import { expect, test } from "@playwright/test";
import { forgetSession, login, loginAs } from "./helpers";

test.describe("account-scoped tab cache", () => {
  test("revisiting an Events tab inside 30 seconds makes no data request", async ({ page }) => {
    await loginAs(page, "student");
    let eventRequests = 0;
    page.on("request", (request) => {
      if (/\/api\/events\?/.test(request.url())) eventRequests += 1;
    });

    await page.goto("/events", { waitUntil: "networkidle" });
    // The cache is written after the response, so wait for the first load to
    // finish before revisiting the tab.
    const firstWeek = page.waitForResponse(
      (response) => response.url().includes("/api/events?") && response.url().includes("tab=this-week"),
    );
    await page.getByRole("radio", { name: "This week" }).click();
    await firstWeek;
    await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
    await expect.poll(() => eventRequests).toBe(1);

    await page.getByRole("radio", { name: "For you" }).click();
    await page.getByRole("radio", { name: "This week" }).click();
    await page.waitForTimeout(600);
    expect(eventRequests).toBe(1);
  });

  test("logging out removes cached account data before the next account signs in", async ({ page }) => {
    await loginAs(page, "student");
    await page.goto("/events", { waitUntil: "networkidle" });
    await page.getByRole("radio", { name: "This week" }).click();
    await expect.poll(() => page.evaluate(async () => {
      const dbs = await indexedDB.databases();
      return dbs.map((db) => db.name);
    })).toContain("konnekt-offline");

    await page.getByRole("button", { name: "Your account menu" }).click();
    await page.getByRole("button", { name: "Log out", exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    forgetSession("student");

    const names = await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name));
    expect(names).not.toContain("konnekt-offline");

    await login(page, "levelmate@nova.edu.ng");
    await page.goto("/events", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
  });
});
