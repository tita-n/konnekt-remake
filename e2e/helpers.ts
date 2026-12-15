import { expect, type Cookie, type Page } from "@playwright/test";
import { totpAt } from "../src/lib/auth/totp";

const sessionCache = new Map<Role, Cookie[]>();

export const DEMO_PASSWORD = "KonnektDemo123!";
export const E2E_MFA_SECRET = process.env.E2E_MFA_SECRET ?? "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const MFA_ACCOUNTS = new Set([
  "admin@konnekt.test",
  "admin@nova.edu.ng",
  "desk@nova.edu.ng",
  "reviewer@nova.edu.ng",
]);

export type Role = "student" | "admin" | "reviewer" | "platform";

/** Logging out revokes the cookie, so the cached state must not be reused. */
export function forgetSession(role: Role): void {
  sessionCache.delete(role);
}

/** Log in through the real UI, waiting for the post-login destination. */
export async function login(page: Page, identifier: string, password = DEMO_PASSWORD): Promise<void> {
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });
  await expect(page.locator("body")).not.toContainText("That email/username and password don't match");
  if (MFA_ACCOUNTS.has(identifier)) {
    // The login response redirects to the role's landing page, which the admin
    // guard then bounces to /mfa. Wait for that navigation to settle, then go
    // to /mfa explicitly: a verified session redirects onward harmlessly.
    await page.waitForLoadState("networkidle");
    await page.goto("/mfa", { waitUntil: "networkidle" });
    await completeMfa(page);
  }
}

/**
 * Admin accounts pass the real TOTP check. A session that is already verified
 * skips the form, which keeps loginAs's cached cookie usable.
 */
export async function completeMfa(page: Page): Promise<void> {
  if (!new URL(page.url()).pathname.startsWith("/mfa")) return;
  const code = totpAt(E2E_MFA_SECRET, Date.now() + 5_000);
  const field = page.locator('input[name="code"]');
  await expect(field).toBeVisible({ timeout: 10_000 });
  await field.fill(code);
  await page.getByRole("button", { name: /Verify and continue|Turn on two-factor/ }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/mfa"), { timeout: 20_000 });
}

/** Sign in once per role and reuse the cookie state for a whole spec. */
export async function loginAs(page: Page, role: Role): Promise<void> {
  const identifiers = {
    student: "student@nova.edu.ng",
    admin: "admin@nova.edu.ng",
    reviewer: "reviewer@nova.edu.ng",
    platform: "admin@konnekt.test",
  } as const;
  const cached = sessionCache.get(role);
  if (cached) {
    await page.context().addCookies(cached);
    await page.goto("/pulse", { waitUntil: "networkidle" });
    // A cookie can expire or be revoked; a real login is the only proof.
    if (!page.url().includes("/login")) {
      // Refresh the step-up timestamp for admin roles before sensitive tests.
      if (role !== "student") {
        await page.goto("/mfa?stepUp=1&next=%2Fpulse", { waitUntil: "networkidle" });
        await completeMfa(page);
      }
      return;
    }
    sessionCache.delete(role);
  }
  await login(page, identifiers[role]);
  sessionCache.set(role, await page.context().cookies());
}
