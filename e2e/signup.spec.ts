import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

async function codeFor(page: Page, email: string): Promise<string> {
  const response = await page.request.get(`/api/dev/last-email?email=${encodeURIComponent(email)}`);
  expect(response.status()).toBe(200);
  const data = (await response.json()) as { code?: string | null };
  expect(data.code).toMatch(/^\d{6}$/);
  return data.code!;
}

async function fillCode(page: Page, code: string): Promise<void> {
  const digits = page.locator('input[aria-label^="Digit "]');
  for (let index = 0; index < code.length; index += 1) {
    await digits.nth(index).fill(code[index]!);
  }
}

async function createAccount(page: Page, options: { fullName: string; username: string; email: string; password: string }): Promise<void> {
  await page.getByLabel("Full name").fill(options.fullName);
  await page.getByLabel("Username").fill(options.username);
  await expect(page.getByText("That username is free.")).toBeVisible({ timeout: 10_000 });
  const email = page.getByLabel("Email address");
  if (await email.isEditable()) {
    await email.fill(options.email);
  } else {
    expect(await email.inputValue()).toBe(options.email);
  }
  await page.getByLabel("Password", { exact: true }).fill(options.password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
}

async function uploadIdAndSubmit(page: Page): Promise<void> {
  await page.getByLabel("Matric number").fill(`SWE/2026/${String(Date.now()).slice(-4)}`);
  await page.locator("#id-photo").setInputFiles("public/icons/icon-192.png");
  await expect(page.getByText(/Compressed to/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.waitForURL(/\/signup\/nova-university\/account/, { timeout: 30_000 });
}

async function finishOnboardingToStatus(page: Page): Promise<void> {
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  const department = page.getByLabel("Department");
  const softwareEngineering = (await department.locator("option").allTextContents()).find((text) =>
    text.startsWith("Software Engineering"),
  );
  expect(softwareEngineering).toBeTruthy();
  await department.selectOption({ label: softwareEngineering! });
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
  await page.waitForURL(/\/status/, { timeout: 30_000 });
}

async function confirmAccountEmail(page: Page, email: string): Promise<void> {
  await page.waitForURL(/\/account\/verify/, { timeout: 30_000 });
  const accountCode = await codeFor(page, email);
  await fillCode(page, accountCode);
  await page.getByRole("button", { name: "Confirm and continue" }).click();
}

async function completeAccountForId(page: Page, options: { fullName: string; username: string; email: string }): Promise<void> {
  await createAccount(page, { ...options, password: "KonnektE2E123!" });
  await confirmAccountEmail(page, options.email);
  await finishOnboardingToStatus(page);
}

test.describe("campus-branded login", () => {
  test("shows the campus from the query and falls back neutrally for unknown slugs", async ({ page, context }) => {
    await page.goto("/login?campus=nova-university", { waitUntil: "networkidle" });
    await expect(page.getByText("Nova University").first()).toBeVisible();
    await expect(page.getByText("Campus login")).toBeVisible();

    await page.goto("/login?campus=not-a-real-campus", { waitUntil: "networkidle" });
    await expect(page.getByText("Nova University")).toHaveCount(0);
    await expect(page.getByText("Log in to your campus space.")).toBeVisible();

    await page.goto("/signup", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: /Nova University/ }).first().click();
    const campus = (await context.cookies()).find((cookie) => cookie.name === "konnekt_last_campus");
    expect(campus?.value).toBe("nova-university");
  });
});

test.describe("student signup journeys", () => {
  test("student email domain verifies automatically and goes straight to onboarding", async ({ page }) => {
    test.setTimeout(120_000);
    const suffix = Date.now().toString(36).slice(-6);
    const email = `e2e_${suffix}@student.nova.edu.ng`;

    await page.goto("/signup/nova-university/email", { waitUntil: "networkidle" });
    await page.getByLabel(/Nova student email/).fill(email);
    await page.getByRole("button", { name: "Send my code" }).click();
    await expect(page.getByText(/We sent a 6-digit code/)).toBeVisible();

    const code = await codeFor(page, email);
    await fillCode(page, code);
    await page.getByRole("button", { name: "Verify my student email" }).click();

    await page.waitForURL(/\/signup\/nova-university\/account/, { timeout: 30_000 });
    await expect(page.getByText(/student email is verified/i)).toBeVisible();
    await createAccount(page, {
      fullName: "Ada Eze",
      username: `email_${suffix}`,
      email,
      password: "KonnektE2E123!",
    });

    await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "Make your profile yours" })).toBeVisible();
  });

  test("ID card signup from method choice survives reload, back/forward and a reopened tab, then reviewer approval allows first login", async ({ page, context }) => {
    test.setTimeout(240_000);
    const suffix = Date.now().toString(36).slice(-6);
    const nameSuffix = suffix.replace(/[0-9]/g, (digit) => "abcdefghij"[Number(digit)]!);
    const email = `id_${suffix}@example.com`;
    const fullName = `Chidi Eze ${nameSuffix}`;

    await page.goto("/signup/nova-university", { waitUntil: "networkidle" });
    await expect(page.getByRole("link", { name: /Upload your student ID/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Use your student email/ })).toBeVisible();
    await expect(page.getByText("Fastest", { exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: /Upload your student ID/ }).click();
    await page.waitForURL(/\/signup\/nova-university\/id/);
    await uploadIdAndSubmit(page);

    // The account step carries the draft's request id and survives navigation.
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await page.goBack({ waitUntil: "networkidle" });
    await page.goForward({ waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    const reopened = await context.newPage();
    await reopened.goto("/signup/nova-university/account", { waitUntil: "networkidle" });
    await expect(reopened.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await reopened.close();

    await completeAccountForId(page, { fullName, username: `id_${suffix}`, email });
    await expect(page.getByRole("heading", { name: /checking your details/i })).toBeVisible();

    await context.clearCookies();
    await login(page, "admin@nova.edu.ng");
    await page.goto("/admin/verification", { waitUntil: "networkidle" });
    await expect(page.getByRole("link").filter({ hasText: fullName }).first()).toBeVisible();
    await page.getByRole("link").filter({ hasText: fullName }).first().click();
    await expect(page.locator('img[alt*="Student ID submitted"]')).toBeVisible();
    await page.getByRole("button", { name: "Approve student" }).click();
    await expect(page.getByText(/approved|verified/i).first()).toBeVisible();

    await context.clearCookies();
    await login(page, email, "KonnektE2E123!");
    await page.goto("/profile/me", { waitUntil: "networkidle" });
    await expect(page.getByText(fullName).first()).toBeVisible();
    await expect(page.getByText(/Software Engineering/).first()).toBeVisible();
    await expect(page.getByText(/300/).first()).toBeVisible();
  });

  test("a Gmail address leads to the ID card path and completes signup", async ({ page }) => {
    test.setTimeout(180_000);
    const suffix = Date.now().toString(36).slice(-6);
    const nameSuffix = suffix.replace(/[0-9]/g, (digit) => "abcdefghij"[Number(digit)]!);
    const email = `gmail_${suffix}@gmail.com`;

    await page.goto("/signup/nova-university/email", { waitUntil: "networkidle" });
    await page.getByLabel(/Nova student email/).fill(email);
    await page.getByRole("button", { name: "Send my code" }).click();
    await expect(page.getByText(/Use your university email address, or verify with your ID card instead/)).toBeVisible();
    await page.getByRole("link", { name: "Verify with ID card instead" }).click();
    await page.waitForURL(/\/signup\/nova-university\/id/);
    await uploadIdAndSubmit(page);
    await completeAccountForId(page, {
      fullName: `Gmail Path ${nameSuffix}`,
      username: `gmail_${suffix}`,
      email,
    });
    await expect(page.getByRole("heading", { name: /checking your details/i })).toBeVisible();
  });

  test("an expired signup restarts at the method choice with a friendly notice, never a dead end", async ({ page }) => {
    await page.goto("/signup/nova-university/account", { waitUntil: "networkidle" });
    await page.waitForURL(/\/signup\/nova-university\?notice=expired/);
    await expect(page.getByText("Your signup session expired.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Upload your student ID/ })).toBeVisible();
  });
});
