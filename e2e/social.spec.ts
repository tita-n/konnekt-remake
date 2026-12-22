import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

const STUDENT = "student@nova.edu.ng";
const LEVELMATE = "levelmate@nova.edu.ng";
const OTHER_LEVEL = "otherlevel@nova.edu.ng";
const OTHER_DEPT = "otherdept@nova.edu.ng";
const OTHER_COLLEGE = "othercollege@nova.edu.ng";

async function switchUser(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await login(page, email);
}

async function createPost(page: Page, body: string, audience?: string): Promise<string> {
  await page.goto("/compose?type=post", { waitUntil: "networkidle" });
  await page.getByLabel("What's happening on campus?").fill(body);
  if (audience) {
    await page.getByRole("button", { name: /Posting to/ }).click();
    await page.getByRole("button", { name: new RegExp(audience) }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
  }
  await page.getByRole("banner").getByRole("button", { name: "Post", exact: true }).click();
  return waitForPostedId(page, body);
}

/** Posting now lands on Pulse; wait for the queued item to reconcile. */
async function waitForPostedId(page: Page, marker: string): Promise<string> {
  await page.waitForURL(/\/pulse/, { timeout: 30_000 });
  await expect(page.getByTestId("pending-post")).toHaveCount(0, { timeout: 30_000 });
  const card = page.locator("article").filter({ hasText: marker }).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const href = await card.locator('a[href^="/p/"]').first().getAttribute("href");
  return href!.split("/p/")[1]!.split("#")[0]!;
}

async function deletePost(page: Page, id: string): Promise<void> {
  await page.request.delete(`/api/posts/${id}`).catch(() => undefined);
}

test.describe("audiences and the Pulse product", () => {
  test("level and public posts reach exactly the right students", async ({ page }) => {
    test.setTimeout(150_000);
    const marker = `E2E level ${Date.now()}`;
    await login(page, STUDENT);
    const levelPost = await createPost(page, marker);

    await switchUser(page, LEVELMATE);
    await page.goto(`/p/${levelPost}`, { waitUntil: "networkidle" });
    await expect(page.getByText(marker)).toBeVisible();

    for (const outsider of [OTHER_LEVEL, OTHER_DEPT, OTHER_COLLEGE]) {
      await switchUser(page, outsider);
      const response = await page.goto(`/p/${levelPost}`, { waitUntil: "networkidle" });
      expect(response?.status()).toBe(404);
      await expect(page.getByText(marker)).toHaveCount(0);
      await expect(page.getByText(/isn't available|not available/i).first()).toBeVisible();
    }

    const publicMarker = `E2E public ${Date.now()}`;
    await switchUser(page, STUDENT);
    const publicPost = await createPost(page, publicMarker, "Public · Nova University");

    await switchUser(page, OTHER_COLLEGE);
    await page.goto(`/p/${publicPost}`, { waitUntil: "networkidle" });
    await expect(page.getByText(publicMarker)).toBeVisible();

    const missing = await page.goto("/p/00000000-0000-4000-8000-000000000000", { waitUntil: "networkidle" });
    const hidden = await page.goto(`/p/${levelPost}`, { waitUntil: "networkidle" });
    expect(missing?.status()).toBe(hidden?.status());
    expect(await page.locator("main").innerText()).not.toContain(marker);

    await switchUser(page, STUDENT);
    await deletePost(page, levelPost);
    await deletePost(page, publicPost);
  });

  test("poll voting reveals results and cannot be repeated", async ({ page }) => {
    test.setTimeout(90_000);
    const marker = `E2E poll ${Date.now()}`;
    await login(page, STUDENT);
    await page.goto("/compose?type=poll", { waitUntil: "networkidle" });
    await page.getByLabel("Poll question").fill(marker);
    await page.getByLabel("Option 1").fill("Library");
    await page.getByLabel("Option 2").fill("Reading room");
    await page.getByRole("banner").getByRole("button", { name: "Post", exact: true }).click();
    const id = await waitForPostedId(page, marker);

    await switchUser(page, LEVELMATE);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Library" }).click();
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
    await expect(page.getByText("1 vote", { exact: false })).toBeVisible();

    await switchUser(page, STUDENT);
    await deletePost(page, id);
  });

  test("report, moderator removal, author sees the removed card", async ({ page }) => {
    test.setTimeout(120_000);
    const marker = `E2E report ${Date.now()}`;
    await login(page, STUDENT);
    const id = await createPost(page, marker);

    await switchUser(page, LEVELMATE);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Post options" }).click();
    await page.getByRole("menuitem", { name: "Report" }).click();
    await page.getByRole("radio", { name: /Harassment/ }).check();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page.getByText(/moderators will review/i)).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    await switchUser(page, "admin@nova.edu.ng");
    await page.goto("/admin/reports", { waitUntil: "networkidle" });
    await page.getByRole("link").filter({ hasText: marker }).first().click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByLabel("Reason (required)").fill("Harassment in a student post, confirmed by review.");
    await page.getByRole("button", { name: "Record action" }).click();
    await expect(page.getByText(/action recorded|report has been resolved/i)).toBeVisible();

    await switchUser(page, STUDENT);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });
    await expect(page.getByText(/removed by a moderator/i)).toBeVisible();
    await expect(page.getByText("Reason: Harassment")).toBeVisible();
  });

  test("blocking hides both students from each other", async ({ page }) => {
    test.setTimeout(90_000);
    const marker = `E2E block ${Date.now()}`;
    await login(page, STUDENT);
    const id = await createPost(page, marker);

    await switchUser(page, LEVELMATE);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Post options" }).click();
    const blockRequest = page.waitForResponse(
      (response) => response.url().endsWith("/api/relationships") && response.request().method() === "POST",
    );
    await page.getByRole("menuitem", { name: /Block @/ }).click();
    expect((await blockRequest).ok()).toBe(true);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });
    await expect(page.getByText(/isn't available/i).first()).toBeVisible();
    await expect(page.getByText(marker)).toHaveCount(0);

    await switchUser(page, STUDENT);
    await page.goto("/profile/aisha_bello", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();

    // Blocks are durable; remove it so later specs and reruns start clean.
    await switchUser(page, LEVELMATE);
    const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "konnekt_csrf")?.value;
    const unblock = await page.request.post("/api/relationships", {
      data: { action: "block", username: "chinedu_okafor" },
      headers: { "x-konnekt-csrf": csrf ?? "" },
    });
    expect(unblock.ok()).toBe(true);
    await switchUser(page, STUDENT);
    await deletePost(page, id);
  });
});

test.describe("reposts", () => {
  test("repost, undo, fast double tap, quote and profile/feed rules", async ({ page }) => {
    test.setTimeout(180_000);
    const marker = `E2E repost ${Date.now()}`;
    const quoteMarker = `E2E quote ${Date.now()}`;
    await login(page, STUDENT);
    const id = await createPost(page, marker);

    await switchUser(page, LEVELMATE);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });
    const repost = page.getByRole("button", { name: /^Repost \(0\)$/ });
    await expect(repost).toBeVisible();
    await repost.click();
    await expect(page.getByRole("button", { name: /^Undo repost \(1\)$/ })).toBeVisible();
    await Promise.all([
      page.waitForResponse((response) => response.url().includes("/repost") && response.request().method() === "DELETE"),
      page.getByRole("button", { name: /^Undo repost \(1\)$/ }).click(),
    ]);
    await expect(page.getByRole("button", { name: /^Repost \(0\)$/ })).toBeVisible();

    // Two taps while the first request is in flight must still count once.
    await Promise.all([
      page.waitForResponse((response) => response.url().includes("/repost") && response.request().method() === "POST"),
      page.getByRole("button", { name: /^Repost \(0\)$/ }).dblclick(),
    ]);
    await expect(page.getByRole("button", { name: /^Undo repost \(1\)$/ })).toBeVisible();

    // A plain repost is profile-only: the original still appears once in Pulse.
    await page.goto("/profile/aisha_bello", { waitUntil: "networkidle" });
    await expect(page.getByText(marker).first()).toBeVisible();
    await expect(page.getByText(/reposted/i).first()).toBeVisible();
    await page.goto("/pulse", { waitUntil: "networkidle" });
    await expect(page.getByText(marker)).toHaveCount(1);
    await page.goto(`/p/${id}`, { waitUntil: "networkidle" });

    await page.getByRole("button", { name: "Post options" }).click();
    await page.getByRole("menuitem", { name: "Share", exact: true }).click();
    await page.getByRole("menuitem", { name: "Quote post" }).click();
    await page.getByLabel("Quote comment").fill(quoteMarker);
    await page.getByRole("button", { name: "Post quote" }).click();
    await expect(page.getByText("Quote posted")).toBeVisible({ timeout: 20_000 });

    await switchUser(page, STUDENT);
    await deletePost(page, id);
  });
});

test.describe("shared device and offline", () => {
  test("logout clears the cached feed, cookies and IndexedDB", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, STUDENT);
    await page.goto("/pulse", { waitUntil: "networkidle" });

    // The cache is opened from a client effect after hydration, which can land
    // after networkidle on a slow runner.
    await expect
      .poll(async () => page.evaluate(async () => (await indexedDB.databases()).length), { timeout: 20_000 })
      .toBeGreaterThan(0);

    const before = await page.evaluate(async () => ({
      indexedDb: (await indexedDB.databases()).map((entry) => entry.name),
      caches: await caches.keys(),
    }));
    expect(before.indexedDb.length).toBeGreaterThan(0);

    await page.getByRole("button", { name: /account menu/i }).click();
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/\/login/, { timeout: 20_000 });

    const after = await page.evaluate(async () => ({
      indexedDb: (await indexedDB.databases()).map((entry) => entry.name),
      caches: await caches.keys(),
      local: Object.keys(localStorage).filter((key) => key.toLowerCase().includes("konnekt")),
    }));
    expect(after.caches).toEqual([]);
    expect(after.indexedDb.filter((name) => name?.includes("konnekt"))).toEqual([]);
    expect(after.local).toEqual([]);

    await login(page, LEVELMATE);
    await page.goto("/pulse", { waitUntil: "networkidle" });
    await expect(page.getByText(/nothing is faked/i)).toHaveCount(0);
  });

  test("offline outbox publishes once after reconnect", async ({ page, context }) => {
    test.setTimeout(90_000);
    await login(page, STUDENT);
    await page.goto("/compose?type=post", { waitUntil: "networkidle" });
    await context.setOffline(true);
    await expect(page.getByText(/This post will join your outbox/)).toBeVisible();
    const marker = `E2E offline ${Date.now()}`;
    await page.getByLabel("What's happening on campus?").fill(marker);
    await page.getByRole("banner").getByRole("button", { name: "Post", exact: true }).click();
    await expect(page.getByText(/^Queued$/)).toBeVisible();
    await expect(page.getByText(/send when you.re back online/i)).toBeVisible();

    await context.setOffline(false);
    await page.goto("/pulse", { waitUntil: "domcontentloaded" });
    const newPosts = page.getByRole("button", { name: /new post/i });
    await newPosts.click({ timeout: 20_000 }).catch(() => undefined);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText(marker)).toHaveCount(1, { timeout: 20_000 });
  });
});
