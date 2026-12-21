import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { DEMO_PASSWORD, login } from "./helpers";

async function codeFor(page: Page, email: string): Promise<string> {
  const response = await page.request.get(`/api/dev/last-email?email=${encodeURIComponent(email)}`);
  expect(response.status()).toBe(200);
  const data = (await response.json()) as { code?: string | null };
  expect(data.code).toMatch(/^\d{6}$/);
  return data.code!;
}

test.describe("day-0 experience", () => {
  test("a fresh account sees the exact creation unlock time before any form and the API agrees", async ({ page }) => {
    test.setTimeout(180_000);
    const suffix = Date.now().toString(36).slice(-6);
    const email = `day0_${suffix}@student.nova.edu.ng`;
    await page.goto("/signup/nova-university/email", { waitUntil: "networkidle" });
    await page.getByLabel(/Nova student email/).fill(email);
    await page.getByRole("button", { name: "Send my code" }).click();
    await expect(page.getByText(/We sent a 6-digit code/)).toBeVisible();
    const code = await codeFor(page, email);
    const digits = page.locator('input[aria-label^="Digit "]');
    for (let index = 0; index < code.length; index += 1) await digits.nth(index).fill(code[index]!);
    await page.getByRole("button", { name: "Verify my student email" }).click();
    await page.waitForURL(/\/signup\/nova-university\/account/, { timeout: 30_000 });
    await page.getByLabel("Full name").fill("Day Zero Student");
    await page.getByLabel("Username").fill(`day0_${suffix}`);
    await expect(page.getByText("That username is free.")).toBeVisible({ timeout: 10_000 });
    await page.getByLabel("Password", { exact: true }).fill("KonnektE2E123!");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
    const department = page.getByLabel("Department");
    const option = (await department.locator("option").allTextContents()).find((text) =>
      text.startsWith("Software Engineering"),
    );
    await department.selectOption({ label: option! });
    await page.getByLabel("Level").selectOption({ label: "300 level" });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "What are you into?" })).toBeVisible();
    const interests = page.getByRole("group", { name: "Your interests" }).getByRole("button");
    await interests.nth(0).click();
    await interests.nth(1).click();
    await interests.nth(2).click();
    await page.getByRole("button", { name: "Continue to communities" }).click();
    await expect(page.getByRole("heading", { name: "Find your people" })).toBeVisible();
    await page.getByRole("button", { name: /Finish and enter Konnekt/ }).click();
    await page.waitForURL(/\/pulse/, { timeout: 30_000 });

    await page.goto("/communities/new", { waitUntil: "networkidle" });
    await expect(page.locator("main").getByText(/You can create communities from (today|tomorrow|on \w+ \d+) at \d{1,2}:\d{2} [AP]M\./)).toBeVisible();
    await expect(page.getByLabel("Community name")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create community" })).toHaveCount(0);

    await page.goto("/events/new", { waitUntil: "networkidle" });
    await expect(page.locator("main").getByText(/You can create events from (today|tomorrow|on \w+ \d+) at \d{1,2}:\d{2} [AP]M\./)).toBeVisible();
    await expect(page.getByLabel("Event title")).toHaveCount(0);

    const csrf = decodeURIComponent((await page.context().cookies()).find((cookie) => cookie.name === "konnekt_csrf")?.value ?? "");
    const community = await page.request.post("/api/communities", {
      headers: { "x-konnekt-csrf": csrf },
      data: {},
    });
    expect(community.status()).toBe(403);
    expect((await community.json()).error).toMatch(/You can create communities from/);
    const event = await page.request.post("/api/events", {
      headers: { "x-konnekt-csrf": csrf },
      data: {},
    });
    expect(event.status()).toBe(403);
    expect((await event.json()).error).toMatch(/You can create events from/);

    // The Create sheet also explains the lock and disables the two options.
    await page.goto("/pulse", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Create", exact: true }).first().click();
    const sheet = page.getByRole("dialog").filter({ hasText: /You can create communities from/ }).last();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: /Start a community/ })).toBeDisabled();
    await expect(sheet.getByRole("button", { name: /Create an event/ })).toBeDisabled();
  });

  test("an empty campus invites the first community and event with a next step", async ({ page }) => {
    test.setTimeout(90_000);
    // Age the Lakeside fixture so they are past the creation wait and can see
    // the Create actions on an empty campus.
    const prisma = new PrismaClient();
    await prisma.user.update({
      where: { email: "student@lakeside.edu.ng" },
      data: { createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
    });
    await prisma.$disconnect();
    await login(page, "student@lakeside.edu.ng", DEMO_PASSWORD);
    await page.goto("/communities", { waitUntil: "networkidle" });
    await expect(page.getByText("Be the first").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Create community" }).first()).toBeVisible();
    await expect(page.getByText("No communities to show")).toHaveCount(0);

    await page.goto("/events", { waitUntil: "networkidle" });
    await expect(page.getByText("Be the first").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Create event" }).first()).toBeVisible();

    await page.goto("/official", { waitUntil: "networkidle" });
    await expect(page.getByText("No announcements yet")).toBeVisible();
    await expect(page.getByText(/Verified university accounts will post notices here/)).toBeVisible();
  });
});
