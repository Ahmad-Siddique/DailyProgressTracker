import { expect, test, type Page } from "@playwright/test";

import { OWNER_EMAIL, OWNER_PASSWORD } from "./helpers/auth";
import { cleanupTargets } from "./helpers/money-db";
import { readOwnerTheme, restoreOwnerTheme } from "./helpers/profile-db";

const skip =
  process.env.PHASE10_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

async function loginOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER_EMAIL);
  await page.getByLabel("Password").fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today/, { timeout: 40_000 });
}

test.describe("Themes and money targets", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(skip, "Supabase owner required");

  test("picks a named theme and keeps it after reload", async ({ page }) => {
    const originalTheme = await readOwnerTheme();
    try {
      await loginOwner(page);
      await page.goto("/settings");
      await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
      await expect(page.getByLabel("Timezone")).toBeVisible({ timeout: 20_000 });

      const picker = page.getByTestId("theme-picker");
      await expect(picker.locator('button[data-testid^="theme-"]')).toHaveCount(
        14,
      );
      await page.getByTestId("theme-neon-tokyo").click();
      await expect(page.getByText("Theme saved.")).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        "neon-tokyo",
      );
      await expect(page.locator("html")).toHaveClass(/dark/);

      await page.reload();
      await expect(page.getByLabel("Timezone")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("theme-neon-tokyo")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        "neon-tokyo",
      );

      await page.getByTestId("theme-sakura").click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "sakura");
      await expect(page.locator("html")).toHaveClass(/light/);
    } finally {
      if (originalTheme) await restoreOwnerTheme(originalTheme);
    }
  });

  test("deposits money into a target and tracks a payment against it", async ({
    page,
  }) => {
    const stamp = Date.now();
    const targetName = `ZZ Target ${stamp}`;
    const depositNote = `ZZ dep ${stamp}`;
    const expenseNote = `ZZ chai ${stamp}`;
    try {
      await loginOwner(page);
      await page.goto("/money");
      await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
      await page.getByRole("tab", { name: "Targets", exact: true }).click();

      const targetForm = page.getByTestId("money-target-form");
      await targetForm.scrollIntoViewIfNeeded();
      await targetForm.getByLabel("Name").fill(targetName);
      await targetForm.getByLabel("Type").selectOption("committee");
      await targetForm.getByRole("button", { name: "Add target" }).click();
      await expect(
        targetForm.getByText(`Added target “${targetName}”.`),
      ).toBeVisible({ timeout: 20_000 });

      const deposit = page.getByTestId("money-deposit-form");
      await deposit.scrollIntoViewIfNeeded();
      await deposit
        .getByLabel("Target", { exact: true })
        .selectOption({ label: targetName });
      await deposit.getByLabel("Amount").fill("20000");
      await deposit.getByLabel("Note (optional)").fill(depositNote);
      await deposit.getByRole("button", { name: "Deposit", exact: true }).click();
      await expect(deposit.getByText(/Deposited PKR 20,000\.00/)).toBeVisible({
        timeout: 20_000,
      });

      const card = page
        .getByTestId("money-target-card")
        .filter({ hasText: targetName });
      await expect(card.getByTestId("target-balance")).toHaveText(
        "PKR 20,000.00",
        { timeout: 20_000 },
      );

      await page.getByRole("tab", { name: "Add", exact: true }).click();
      const entry = page.getByTestId("money-entry-form");
      await entry.scrollIntoViewIfNeeded();
      await entry.getByLabel("Amount").fill("350");
      await entry.getByLabel("Description (optional)").fill(expenseNote);
      await entry
        .getByLabel("Pay from target (optional)")
        .selectOption({ label: targetName });
      await expect(entry.getByTestId("money-target-hint")).toContainText(
        "after this payment PKR 19,650.00",
      );
      await entry.getByRole("button", { name: "Save", exact: true }).click();
      await expect(entry.getByText("Expense saved.")).toBeVisible({
        timeout: 20_000,
      });

      await page.getByRole("tab", { name: "Targets", exact: true }).click();
      await expect(card.getByTestId("target-balance")).toHaveText(
        "PKR 19,650.00",
        { timeout: 20_000 },
      );
      await expect(card).toContainText("Spent PKR 350.00");
      await page.getByRole("tab", { name: "History", exact: true }).click();
      await expect(
        page.locator("li", { hasText: expenseNote }).first(),
      ).toContainText(targetName);
    } finally {
      await cleanupTargets(targetName);
    }
  });
});
