import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

const OFFICER = "officer@nova.edu.ng";
const FRESHER = "fresher@nova.edu.ng";
const SENIOR = "student@nova.edu.ng";
const OTHER_COLLEGE = "othercollege@nova.edu.ng";

async function switchUser(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await login(page, email);
}

async function findPostId(page: Page, marker: string): Promise<string> {
  await page.goto("/pulse", { waitUntil: "networkidle" });
  const card = page.locator("article").filter({ hasText: marker }).first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const href = await card.locator('a[href*="/p/"]').first().getAttribute("href");
  return href!.split("/p/")[1]!.split("#")[0]!;
}

async function createAdvancedPost(page: Page, body: string, scope: string, level?: number): Promise<string> {
  await page.goto("/compose?type=post", { waitUntil: "networkidle" });
  await page.getByLabel("What's happening on campus?").fill(body);
  await page.getByRole("button", { name: /Posting to/ }).click();
  await page.getByRole("button", { name: /Choose a scope and levels/ }).click();
  await page.getByLabel("Scope", { exact: true }).fill(scope);
  await page.getByRole("button", { name: new RegExp(scope) }).first().click();
  if (level !== undefined) {
    await page.getByRole("button", { name: String(level), exact: true }).click();
  }
  await page.getByRole("button", { name: "Use this audience", exact: true }).click();
  await expect(page.getByRole("button", { name: /Posting to/ })).toContainText(level ? `${level} level` : "All levels");
  const created = page.waitForResponse(
    (response) => response.url().includes("/api/posts") && response.request().method() === "POST",
    { timeout: 60_000 },
  );
  await page.getByRole("banner").getByRole("button", { name: "Post", exact: true }).click();
  await created.catch(() => undefined);
  await page.waitForURL(/\/pulse/, { timeout: 30_000 });
  await page.waitForTimeout(500);
  return body;
}

test.describe("officer audience scopes", () => {
  test("a college officer reaches one level across the college, and nobody else", async ({ page }) => {
    test.setTimeout(150_000);
    const marker = `E2E officer ${Date.now()}`;
    await login(page, OFFICER);
    await createAdvancedPost(page, marker, "College of Engineering", 100);

    await switchUser(page, FRESHER);
    const postId = await findPostId(page, marker);
    await page.goto(`/p/${postId}`, { waitUntil: "networkidle" });
    await expect(page.getByText(marker)).toBeVisible();

    for (const outsider of [SENIOR, OTHER_COLLEGE]) {
      await switchUser(page, outsider);
      const response = await page.goto(`/p/${postId}`, { waitUntil: "networkidle" });
      expect(response?.status()).toBe(404);
      await expect(page.getByText(marker)).toHaveCount(0);
    }

    await switchUser(page, OFFICER);
    await page.request.delete(`/api/posts/${postId}`).catch(() => undefined);
  });

  test("students never see the advanced picker and forged requests are refused", async ({ page }) => {
    await login(page, FRESHER);
    await page.goto("/compose?type=post", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Posting to/ }).click();
    await expect(page.getByRole("button", { name: /Choose a scope and levels/ })).toHaveCount(0);

    const forged = await page.request.post("/api/posts", {
      data: {
        type: "POST",
        body: `E2E forged ${Date.now()}`,
        audience: { path: ["PUBLIC"], levels: [100] },
      },
      headers: { "x-konnekt-csrf": await csrf(page) },
    });
    expect(forged.status()).toBe(403);
  });

  test("admin officers console shows scoped assignments", async ({ page }) => {
    await login(page, "admin@nova.edu.ng");
    const response = await page.goto("/admin/officers", { waitUntil: "networkidle" });
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1").filter({ hasText: "Officers" })).toBeVisible();
    await expect(page.locator("article").filter({ hasText: /college_officer/i }).first()).toBeVisible();
    await expect(page.getByText(/Every assignment and removal keeps a reason/i)).toBeVisible();
  });
});

async function csrf(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === "konnekt_csrf")?.value ?? "";
}
