import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers";

test.describe("follows and people discovery", () => {
  test("a student follows and unfollows from discovery, then finds people by search", async ({ page }) => {
    await loginAs(page, "student");
    await page.goto("/people", { waitUntil: "networkidle" });

    await expect(page.getByRole("heading", { name: "Discover people" })).toBeVisible();
    const aisha = page.locator("li", { hasText: "Aisha Bello" }).first();
    await expect(aisha).toBeVisible();
    // Start from unfollowed whatever a previous run left behind.
    if (await aisha.getByRole("button", { name: "Following", exact: true }).isVisible().catch(() => false)) {
      await aisha.getByRole("button", { name: "Following", exact: true }).click();
      await expect(aisha.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
    }
    await aisha.getByRole("button", { name: "Follow", exact: true }).click();
    await expect(aisha.getByRole("button", { name: "Following", exact: true })).toBeVisible();

    await page.goto("/profile/aisha_bello", { waitUntil: "networkidle" });
    await expect(page.getByRole("link", { name: /follower/i }).first()).toBeVisible();
    const followButton = page.getByRole("button", { name: "Following", exact: true });
    await expect(followButton).toBeVisible();
    await followButton.click();
    await expect(page.getByRole("button", { name: "Follow", exact: true })).toBeVisible();

    await page.goto("/people", { waitUntil: "networkidle" });
    await page.getByRole("searchbox", { name: /search people/i }).fill("Aisha");
    await expect(page.locator("li", { hasText: "Aisha Bello" }).first()).toBeVisible();
  });

  test("Not interested hides a suggestion and remembers it, and the Following chip works", async ({ page }) => {
    await loginAs(page, "student");
    await page.goto("/people", { waitUntil: "networkidle" });

    const tunde = page.locator("li", { hasText: "Tunde Adeyemi" }).first();
    if (await tunde.isVisible().catch(() => false)) {
      const dismissed = page.waitForResponse(
        (response) => response.url().includes("/api/people/dismiss") && response.ok(),
      );
      await tunde.getByRole("button", { name: /Not interested in Tunde Adeyemi/ }).click();
      await expect(page.locator("li", { hasText: "Tunde Adeyemi" })).toHaveCount(0);
      // The row disappears optimistically; wait for the write before reloading.
      await dismissed;
      await page.reload({ waitUntil: "networkidle" });
      await expect(page.locator("li", { hasText: "Tunde Adeyemi" })).toHaveCount(0);
    }

    await page.goto("/pulse", { waitUntil: "networkidle" });
    const following = page.getByRole("button", { name: "Following", exact: true });
    await expect(following).toBeVisible();
    await following.click();
    await expect(following).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "Pulse" })).toHaveCount(1);
  });
});
