import { expect, test, type Page } from "@playwright/test";
import { loginAs, login } from "./helpers";

const STUDENT = "student@nova.edu.ng";
const OTHER_DEPT = "otherdept@nova.edu.ng";

async function switchUser(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await login(page, email);
}

test.describe("Fix Pack 3 small functional bugs", () => {
  test("question topic tags accept campus text and Public wording is consistent", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, STUDENT);

    await page.goto("/compose?type=post", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Posting to/ }).click();
    const picker = page.getByRole("dialog", { name: "Who can see this?" });
    await expect(picker).toContainText("Public · Nova University");
    await expect(picker).toContainText("Whole university");
    await expect(picker).toContainText("Only people in this audience will see your post.");
    await expect(picker).not.toContainText("Everyone at my university");
    await page.getByRole("button", { name: "Done", exact: true }).click();

    const marker = `Topic tag ${Date.now()}`;
    await page.goto("/compose?type=question", { waitUntil: "networkidle" });
    await page.getByLabel("Ask a clear question").fill(`${marker} materials?`);
    await page.locator("#topic-tag").fill("CSC 301");
    await page.getByLabel("Details").fill("Where can I find the tutorial sheets for this course?");
    await page.getByRole("banner").getByRole("button", { name: "Post", exact: true }).click();
    await page.waitForURL(/\/pulse/, { timeout: 30_000 });
    await expect(page.getByTestId("pending-post")).toHaveCount(0, { timeout: 30_000 });
    const card = page.locator("article").filter({ hasText: marker }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText("#CSC 301");

    const href = await card.locator('a[href^="/p/"]').first().getAttribute("href");
    const postId = href?.split("/p/")[1]?.split("#")[0];

    let eventsError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await page.goto("/events", { waitUntil: "domcontentloaded" });
        eventsError = undefined;
        break;
      } catch (error) {
        eventsError = error;
        if (!/ERR_CONNECTION_RESET|ERR_CONNECTION_REFUSED|ERR_EMPTY_RESPONSE/.test(String(error))) throw error;
        await page.waitForTimeout(750 * (attempt + 1));
      }
    }
    if (eventsError) throw eventsError;
    await expect(page.getByText("Public · Nova University").first()).toBeVisible();

    if (postId) await page.request.delete(`/api/posts/${postId}`).catch(() => undefined);
  });

  test("Pulse honours the filter parameter and session expiry is real", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, STUDENT);
    await page.goto("/pulse?filter=public", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "Public", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.goto("/pulse?filter=not-a-filter", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");

    await page.goto("/settings/account", { waitUntil: "networkidle" });
    const sessions = page.locator("main");
    await expect(sessions).not.toContainText("expires just now");
    await expect(sessions.getByText(/expires in/).first()).toBeVisible();
  });

  test("reply toggle, profile share toast and group usernames behave", async ({ page }) => {
    test.setTimeout(150_000);
    await page.addInitScript(() => {
      try {
        Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      } catch {
        // The browser may not allow redefining navigator.share.
      }
    });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await login(page, STUDENT);

    await page.goto("/pulse", { waitUntil: "networkidle" });
    const href = await page.locator('article a[href^="/p/"]').first().getAttribute("href");
    const postId = href!.split("/p/")[1]!.split("#")[0]!;
    await page.goto(`/p/${postId}`, { waitUntil: "networkidle" });
    const marker = `reply parent ${Date.now()}`;
    await page.getByLabel("Add a comment").fill(marker);
    await page.getByRole("button", { name: "Send comment" }).click();
    await expect(page.getByText(marker)).toBeVisible();
    const parent = page.locator("#comments > ul > li").filter({ hasText: marker }).first();
    const addReply = async (text: string, visibleNow = true) => {
      await parent.getByRole("button", { name: "Reply", exact: true }).first().click();
      await parent.getByLabel(/Reply to/).first().fill(text);
      await parent.getByRole("button", { name: "Send reply" }).first().click();
      if (visibleNow) await expect(parent.getByText(text)).toBeVisible();
    };
    await addReply(`reply one ${Date.now()}`);
    await expect(parent.getByRole("button", { name: /View .* repl|Hide replies/i })).toHaveCount(0);
    await addReply(`reply two ${Date.now()}`);
    const thirdReply = `reply three ${Date.now()}`;
    await addReply(thirdReply, false);
    const toggle = parent.getByRole("button", { name: "View 1 more reply" });
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(parent.getByRole("button", { name: "Hide replies" })).toBeVisible();
    await expect(parent.getByText(thirdReply)).toBeVisible();
    await parent.getByRole("button", { name: "Hide replies" }).click();
    await expect(toggle).toBeVisible();

    await page.goto("/profile/me", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Share profile" }).click();
    await expect(page.getByRole("status").getByText("Link copied")).toBeVisible();

    await page.goto("/profile/ngozi_eze", { waitUntil: "networkidle" });
    const followingNow = page.getByRole("button", { name: "Following", exact: true });
    if (await followingNow.isVisible().catch(() => false)) {
      await followingNow.click();
      await expect(page.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Follow", exact: true }).click();
    await expect(page.getByRole("button", { name: "Following", exact: true })).toBeVisible();
    await switchUser(page, OTHER_DEPT);
    await page.goto("/notifications", { waitUntil: "networkidle" });
    await expect(page.getByText(/@chinedu_okafor/).first()).toBeVisible({ timeout: 30_000 });
    await switchUser(page, STUDENT);
    await page.goto("/profile/ngozi_eze", { waitUntil: "networkidle" });
    const following = page.getByRole("button", { name: "Following", exact: true });
    if (await following.isVisible().catch(() => false)) {
      await following.click();
      await expect(page.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
    }

    await page.goto("/inbox", { waitUntil: "networkidle" });
    await page.locator('a[href^="/inbox/"]').filter({ hasText: "CSC 204 study group" }).first().click();
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Conversation details" }).click();
    await expect(page.getByText("@chinedu_okafor").first()).toBeVisible();
  });

  test("404 pages share one title and heading, including hidden consoles", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    for (const path of ["/definitely-not-a-real-page", "/admin", "/platform"]) {
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(404);
      await expect(page).toHaveTitle("Page not found · Konnekt");
      await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();
    }
  });

  test("developer notes and duplicate appearance controls are gone", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, STUDENT);

    await page.goto("/inbox", { waitUntil: "networkidle" });
    await expect(page.locator("main")).not.toContainText("Live updates are on polling");
    await expect(page.locator("main")).not.toContainText("30 seconds");

    await page.goto("/settings/notifications", { waitUntil: "networkidle" });
    await expect(page.locator("main")).not.toContainText("Push isn't configured");
    await expect(page.getByRole("heading", { name: "Push on this device" })).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("konnekt:followed")));
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goto("/settings/about", { waitUntil: "networkidle" });
    await expect(page.locator("main")).toContainText("Version 1.0");
    await expect(page.locator("main")).not.toContainText("Phase 0");

    await page.goto("/settings/appearance", { waitUntil: "networkidle" });
    await expect(page.locator("main")).not.toContainText("Surfaces are currently");
    await expect(page.locator("main")).not.toContainText("Glass is off");
    for (const name of ["Light", "Dark", "System"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
    }
    await expect(page.getByRole("radiogroup", { name: "Theme" })).toHaveCount(0);
  });
});
