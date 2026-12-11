import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login, loginAs } from "./helpers";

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
    const box = page.getByRole("combobox", { name: "Message", exact: true });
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

  test("the Inbox tab opens the real inbox with a new-message control", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/pulse", { waitUntil: "networkidle" });
    await page.locator('a[href="/inbox"]:visible').first().click();
    await page.waitForURL(/\/inbox$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Chats/ })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Requests/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "New message" })).toBeVisible();
    await scan(page, "inbox entry point");
  });

  test("the new message sheet offers search, recents, follows and groups", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/inbox", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "New message" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "New message" })).toBeVisible();
    await expect(dialog.getByLabel("Search students")).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "Create group" })).toBeVisible();
    await expect(dialog.getByText(/Recent|People you follow/).first()).toBeVisible();
    await scan(page, "new message sheet");
  });

  test("another student's profile offers Message next to Follow and opens a chat", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/profile/aisha_bello", { waitUntil: "networkidle" });
    const message = page.getByRole("button", { name: /^(Message|Send message request to) Aisha Bello/ });
    await expect(message).toBeVisible();
    await expect(page.getByRole("button", { name: /Follow|Following/ }).first()).toBeVisible();
    await message.click();
    await page.waitForURL(/\/inbox\/[^/]+$/, { timeout: 20_000 });
    await expect(page.getByRole("combobox", { name: "Message", exact: true })).toBeVisible();
  });

  test("a closed inbox refuses both the profile button and the conversations API", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/profile/closed_inbox", { waitUntil: "networkidle" });
    await expect(page.getByText("Not accepting messages")).toBeVisible();
    await expect(page.getByRole("button", { name: /Message Closed Inbox/ })).toBeDisabled();

    // The API used to be a route around the profile button. It must answer the
    // same way: a generic refusal with no conversation row created.
    const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "konnekt_csrf")?.value ?? "";
    const response = await page.request.post("/api/conversations", {
      data: { username: "closed_inbox" },
      headers: { "x-konnekt-csrf": decodeURIComponent(csrf) },
    });
    expect(response.status()).toBe(403);
    expect(await response.text()).not.toContain("closed_inbox");
  });

  test("people rows and follower lists expose a named Message action", async ({ page }) => {
    test.setTimeout(90_000);
    await loginAs(page, "student");
    await page.goto("/people", { waitUntil: "networkidle" });
    const rowAction = page.getByRole("button", { name: /^(Message|Send message request to) / }).first();
    await expect(rowAction).toBeVisible();
    await rowAction.click();
    await page.waitForURL(/\/inbox\/[^/]+$/, { timeout: 20_000 });

    await page.goto("/profile/aisha_bello/followers", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Followers", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Message|Send message request to) / }).first()).toBeVisible();
  });

  test("an empty inbox offers Find people and New message", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, "quiet@nova.edu.ng");
    await page.goto("/inbox", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Your inbox is quiet" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Find people" })).toBeVisible();
    await expect(page.getByRole("button", { name: "New message" }).first()).toBeVisible();
    await page.getByRole("radio", { name: /Requests/ }).click();
    await expect(page.getByText(/Requests are first messages/)).toBeVisible();
  });

  test("a first follow shows a one-time hint pointing at Message", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, "quiet@nova.edu.ng");
    await page.goto("/profile/aisha_bello", { waitUntil: "networkidle" });
    const follow = page.getByRole("button", { name: "Follow", exact: true });
    if (await follow.isVisible().catch(() => false)) {
      await follow.click();
    } else {
      await page.getByRole("button", { name: "Following", exact: true }).click();
      await page.getByRole("button", { name: "Follow", exact: true }).click();
    }
    await expect(page.getByText(/You can start a chat with the Message button above/)).toBeVisible();
    // The follow is also a push opt-in moment; dismiss that sheet first.
    const notNow = page.getByRole("button", { name: "Not now" });
    if (await notNow.isVisible().catch(() => false)) await notNow.click();
    await page.getByRole("button", { name: "Dismiss messaging hint" }).click();
    await expect(page.getByText(/You can start a chat with the Message button above/)).toHaveCount(0);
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
