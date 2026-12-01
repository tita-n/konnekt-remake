import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { login, loginAs } from "./helpers";

const db = new PrismaClient();

test.afterAll(async () => {
  await db.$disconnect();
});

test.describe("platform account safety", () => {
  test("the people directory exposes status and keeps the last platform admin untouchable", async ({ page }) => {
    await loginAs(page, "platform");
    await page.goto("/platform/users", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "People" })).toBeVisible();
    await page.getByLabel("Search people").fill("konnekt_admin");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("Platform Administrator").first()).toBeVisible();

    await page.getByText("Platform Administrator").first().click();
    await expect(page.getByRole("heading", { name: "Platform Administrator" })).toBeVisible();
    await expect(page.getByText(/last active platform admin/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Suspend account/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  });

  test("an unknown person id is a 404, not an empty console", async ({ page }) => {
    await loginAs(page, "platform");
    const response = await page.goto("/platform/users/does-not-exist");
    expect(response?.status()).toBe(404);
  });

  test("university admins, reviewers and students cannot open the people console", async ({ page }) => {
    for (const role of ["admin", "reviewer", "student"] as const) {
      await page.context().clearCookies();
      await loginAs(page, role);
      const response = await page.goto("/platform/users");
      expect(response?.status(), role).toBe(404);
    }
  });
});

test.describe("suspended account surface", () => {
  test("a suspended student can only appeal, export and log out", async ({ page }) => {
    const student = await db.user.findUniqueOrThrow({
      where: { email: "suspended@nova.edu.ng" },
      select: { id: true, universityId: true },
    });
    try {
      await db.user.update({ where: { id: student.id }, data: { status: "SUSPENDED" } });
      await db.auditLog.create({
        data: {
          actorId: null,
          universityId: student.universityId,
          action: "student.suspended",
          targetType: "User",
          targetId: student.id,
          metadata: { from: "VERIFIED", to: "SUSPENDED", reason: "E2E safety check", until: null },
        },
      });
      await db.session.updateMany({ where: { userId: student.id, revokedAt: null }, data: { revokedAt: new Date() } });

      await login(page, "suspended@nova.edu.ng");
      await expect(page).toHaveURL(/\/suspended/);
      await expect(page.getByRole("heading", { name: "Your account is suspended" })).toBeVisible();
      await expect(page.getByText("E2E safety check")).toBeVisible();

      const pulse = await page.goto("/pulse");
      expect(pulse?.url()).toContain("/suspended");

      const exportResponse = await page.request.get("/api/account/export");
      expect(exportResponse.status()).toBe(200);
      expect(exportResponse.headers()["content-type"]).toContain("application/json");

      await expect(page.getByLabel("Appeal this decision")).toBeVisible();
      await page.getByLabel("Appeal this decision").fill("This is a full test appeal with enough context for review.");
      await page.getByRole("button", { name: "Send appeal" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Appeal sent" })).toBeVisible();

      await page.getByRole("button", { name: "Log out" }).click();
      await expect(page).toHaveURL(/\/login/);
    } finally {
      await db.user.update({ where: { id: student.id }, data: { status: "SUSPENDED" } });
      await db.session.deleteMany({ where: { userId: student.id } });
    }
  });
});
