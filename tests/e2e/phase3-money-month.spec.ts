import { expect, test, type Page } from "@playwright/test";

import { signInOwner } from "./helpers/auth";
import {
  cleanupMoneyRows,
  createTestCategory,
} from "./helpers/money-db";

const skip =
  process.env.PHASE3_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

function ownerMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function entryForm(page: Page) {
  return page.getByTestId("money-entry-form");
}

let pendingCleanup: { note: string; categoryId: string | null } | null = null;

test.describe("Phase 3 money month view", () => {
  test.describe.configure({ timeout: 90_000 });
  test.skip(skip, "Supabase owner required");

  test.beforeEach(async ({ page }) => {
    await signInOwner(page);
  });

  test.afterEach(async () => {
    if (!pendingCleanup) return;
    await cleanupMoneyRows(pendingCleanup.note, pendingCleanup.categoryId);
    pendingCleanup = null;
  });

  test("tracks a month, sets a budget, switches months, and previews AI finance", async ({
    page,
  }) => {
    const stamp = Date.now();
    const note = `E2E money ${stamp}`;
    const categoryName = `E2E Category ${stamp}`;
    const categoryId = await createTestCategory(categoryName);
    pendingCleanup = { note, categoryId };
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    try {
      await page.goto("/money");
      await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
      await page.getByRole("tab", { name: "Add", exact: true }).click();

      const form = entryForm(page);
      await form.getByLabel("Amount").fill("123.45");
      await form.getByLabel("Category").selectOption({ label: categoryName });
      await form.getByLabel("Description (optional)").fill(`${note} expense`);
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await expect(form.getByText("Expense saved.")).toBeVisible({
        timeout: 20_000,
      });

      await page.getByRole("tab", { name: "History", exact: true }).click();
      await expect(
        page.locator("li", { hasText: `${note} expense` }).first(),
      ).toBeVisible({ timeout: 20_000 });

      await page.getByRole("tab", { name: "Overview", exact: true }).click();
      await expect(
        page.getByRole("button", { name: new RegExp(categoryName) }),
      ).toBeVisible({ timeout: 20_000 });

      await page.getByRole("tab", { name: "Add", exact: true }).click();
      await form.getByRole("button", { name: "Income", exact: true }).click();
      await form.getByLabel("Amount").fill("500.00");
      await form.getByLabel("Category").selectOption({ label: "Salary" });
      await form.getByLabel("Description (optional)").fill(`${note} income`);
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await expect(form.getByText("Income saved.")).toBeVisible({
        timeout: 20_000,
      });

      await page.getByRole("tab", { name: "Budgets", exact: true }).click();
      const budgetRow = page
        .locator('[data-testid="budget-item"]:visible')
        .filter({ hasText: categoryName })
        .first();
      await budgetRow
        .getByLabel(`Budget for ${categoryName}`)
        .fill("100.00");
      await budgetRow.getByRole("button", { name: "Save", exact: true }).click();
      await expect(budgetRow.getByText(/over/)).toBeVisible({
        timeout: 20_000,
      });

      await page.getByRole("tab", { name: "Overview", exact: true }).click();
      const monthInput = page.getByRole("textbox", {
        name: "Month",
        exact: true,
      });
      await monthInput.fill(previousMonth(ownerMonth()));
      await expect(page.getByText(/Browsing/)).toBeVisible();
      await page
        .getByRole("button", { name: "This month", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Money", exact: true }),
      ).toBeVisible();

      await page.getByRole("button", { name: "Ask AI", exact: true }).click();
      const panel = page.getByRole("dialog", { name: "Dayboard AI" });
      await expect(panel).toBeVisible();
      await expect(panel.getByText(/Finance ·/).first()).toBeVisible();
      await expect(panel.getByText(/Spending PKR/)).toBeVisible({
        timeout: 20_000,
      });

      expect(pageErrors).toEqual([]);
    } finally {
      await cleanupMoneyRows(note, categoryId);
      pendingCleanup = null;
    }
  });
});
