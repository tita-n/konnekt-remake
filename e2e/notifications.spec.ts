import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const STUDENT = "student@nova.edu.ng";
// Isolated seed account: no other spec follows this profile, so the two
// specs cannot race on the same follow edge.
const QUIET = "quiet@nova.edu.ng";

test.describe("notification center", () => {
  test("a follow lands in the target's center and can be marked read", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, STUDENT);
    await page.goto("/profile/sade_adebayo", { waitUntil: "networkidle" });
    const following = page.getByRole("button", { name: "Following", exact: true });
    if (await following.isVisible().catch(() => false)) {
      await following.click();
      await expect(page.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Follow", exact: true }).click();
    await expect(page.getByRole("button", { name: "Following", exact: true })).toBeVisible();

    await page.context().clearCookies();
    await login(page, QUIET);
    await page.goto("/notifications", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
    await expect(page.getByText(/started following you/).first()).toBeVisible({ timeout: 30_000 });

    const bell = page.getByRole("link", { name: "Notifications" });
    await expect(bell).toBeVisible();
    await page.getByRole("button", { name: "Mark all read" }).click();
    await expect(page.getByText("All caught up.")).toBeVisible({ timeout: 15_000 });
  });

  test("the mentions tab and settings toggles work", async ({ page }) => {
    await login(page, STUDENT);
    await page.goto("/notifications", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Mentions" }).click();
    await expect(page.getByRole("tab", { name: "Mentions" })).toHaveAttribute("aria-selected", "true");

    await page.goto("/settings/notifications", { waitUntil: "networkidle" });
    const followers = page.getByRole("checkbox", { name: /New followers/ });
    const before = await followers.isChecked();
    await followers.setChecked(!before);
    await page.getByRole("button", { name: "Save notification settings" }).click();
    await expect(page.getByText("Notification settings saved.")).toBeVisible({ timeout: 15_000 });
    await page.reload({ waitUntil: "networkidle" });
    const after = page.getByRole("checkbox", { name: /New followers/ });
    if (before) await expect(after).not.toBeChecked();
    else await expect(after).toBeChecked();
    // Restore so the shared demo account stays predictable for other specs.
    await page.getByRole("checkbox", { name: /New followers/ }).setChecked(before);
    await page.getByRole("button", { name: "Save notification settings" }).click();
    await expect(page.getByText("Notification settings saved.")).toBeVisible({ timeout: 15_000 });

    // The opt-in sheet must never open on a plain page load.
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
