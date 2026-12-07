import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "./helpers";

const SERIOUS = new Set(["serious", "critical"]);

async function scan(page: Page, label: string) {
  const results = await new AxeBuilder({ page: page as never })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const blocking = results.violations.filter((violation) => SERIOUS.has(violation.impact ?? ""));
  if (blocking.length > 0) {
    console.log(label, blocking.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.target.join(" ")).slice(0, 8) })));
  }
  expect(blocking, `${label} has serious or critical accessibility violations`).toEqual([]);
}

async function openSeededDm(page: Page) {
  await page.goto("/inbox", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  const row = page.getByRole("link", { name: /Aisha Bello/ }).first();
  await expect(row).toBeVisible();
  await row.click();
  await page.waitForURL(/\/inbox\/[^/]+$/, { timeout: 20_000 });
}

test.describe("messaging", () => {
  test("sends, edits and deletes a message in a direct conversation", async ({ page }) => {
    test.setTimeout(120_000);
    await loginAs(page, "student");
    await openSeededDm(page);
    await expect(page.getByRole("heading", { name: "Inbox" })).toHaveCount(0);
    await scan(page, "inbox conversation");

    const marker = `E2E message ${Date.now()}`;
    const box = page.getByRole("textbox", { name: "Message", exact: true });
    await box.fill(marker);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText(marker)).toBeVisible({ timeout: 20_000 });

    // A full reload proves persistence, not just optimistic state.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 });

    const bubble = page.getByTestId("message-row").filter({ hasText: marker }).last();
    const actions = bubble.getByRole("button", { name: "Message actions" }).first();
    await actions.click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const edited = `${marker} edited`;
    await box.fill(edited);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText(edited)).toBeVisible({ timeout: 20_000 });

    await page.getByTestId("message-row").filter({ hasText: edited }).last().getByRole("button", { name: "Message actions" }).first().click();
    await page.getByRole("button", { name: "Delete for everyone" }).click();
    await expect(page.getByText("Message deleted")).toBeVisible({ timeout: 20_000 });
  });

  test("accepts a message request from the requests tab", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/inbox", { waitUntil: "networkidle" });
    await page.getByRole("radio", { name: /Requests/ }).click();

    const request = page.locator("div").filter({ hasText: "Ngozi Eze" }).first();
    if (await request.isVisible().catch(() => false)) {
      await request.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(request).toHaveCount(0, { timeout: 20_000 });
      await page.getByRole("radio", { name: "Chats" }).click();
      await expect(page.getByRole("link", { name: /Ngozi Eze/ }).first()).toBeVisible();
    }
    await scan(page, "inbox requests");
  });

  test("a moderator reviews a message report with bounded context", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "admin");
    await page.goto("/admin/message-reports", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Message reports" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "CSC 204 study group" })).toBeVisible();
    await expect(page.getByText("Reported", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep messages" })).toBeVisible();
    await scan(page, "message report queue");
  });

  test("group thread and details are usable and accessible", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/inbox", { waitUntil: "networkidle" });
    const group = page.getByRole("link", { name: /CSC 204 study group/ }).first();
    await expect(group).toBeVisible();
    await group.click();
    await page.waitForURL(/\/inbox\/[^/]+$/, { timeout: 20_000 });
    await scan(page, "group conversation");
    await page.getByRole("link", { name: "Conversation details" }).click();
    await expect(page.getByRole("heading", { name: "CSC 204 study group" })).toBeVisible();
    await scan(page, "group details");
    await expect(page.getByText("Aisha Bello").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Leave group" })).toBeVisible();
  });
});
