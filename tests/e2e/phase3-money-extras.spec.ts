import { expect, test, type Page } from "@playwright/test";

import { signInOwner } from "./helpers/auth";
import {
  cleanupMoneyRows,
  cleanupRecurringRows,
  createTestCategory,
} from "./helpers/money-db";

const skip =
  process.env.PHASE3_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

function entryForm(page: Page) {
  return page.getByTestId("money-entry-form");
}

function nextMonthStart(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(
    2,
    "0",
  )}-01`;
}

let pendingCleanup: {
  note: string;
  categoryId: string | null;
  recurringPrefix?: string;
} | null = null;

test.describe("Phase 3 money extras", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(skip, "Supabase owner required");

  test.beforeEach(async ({ page }) => {
    await signInOwner(page);
  });

  test.afterEach(async () => {
    if (!pendingCleanup) return;
    await cleanupMoneyRows(pendingCleanup.note, pendingCleanup.categoryId);
    if (pendingCleanup.recurringPrefix) {
      await cleanupRecurringRows(pendingCleanup.recurringPrefix);
    }
    pendingCleanup = null;
  });

  test("repeat chip, calculator, tags, heatmap and sparkline", async ({
    page,
  }) => {
    const stamp = Date.now();
    const note = `E2E extra ${stamp}`;
    const categoryName = `E2E Extra ${stamp}`;
    const tag = `e2etag${stamp}`;
    const categoryId = await createTestCategory(categoryName);
    pendingCleanup = { note, categoryId };

    await page.goto("/money");
    await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
    await page.getByRole("tab", { name: "Add", exact: true }).click();

    const form = entryForm(page);
    await form.getByLabel("Amount").fill("123.45");
    await form.getByLabel("Description (optional)").fill(`${note} chai`);
    await form.getByLabel("Category").selectOption({ label: categoryName });
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText("Expense saved.")).toBeVisible({
      timeout: 20_000,
    });

    const chip = form
      .getByTestId("frequent-chip")
      .filter({ hasText: `${note} chai` })
      .first();
    await expect(chip).toBeVisible({ timeout: 20_000 });
    await chip.click();
    await expect(form.getByLabel("Amount")).toHaveValue("123.45");

    await form.getByLabel("Amount").fill("2*350");
    await expect(form.getByText(/= (PKR|USD) 700\.00/)).toBeVisible();
    await form.getByLabel("Description (optional)").fill(`${note} calc`);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText("Expense saved.")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("tab", { name: "History", exact: true }).click();
    await expect(page.getByText(/-(PKR|USD) 700\.00/).first()).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("tab", { name: "Add", exact: true }).click();
    await form.getByLabel("Amount").fill("50");
    await form.getByLabel("Description (optional)").fill(`${note} tag`);
    await form.getByTestId("money-more-options").locator("summary").click();
    await form.getByLabel("Tags (optional)").fill(tag);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText("Expense saved.")).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("tab", { name: "History", exact: true }).click();
    const tagChip = page.getByTestId("tag-chip").filter({ hasText: tag }).first();
    await expect(tagChip).toBeVisible({ timeout: 20_000 });
    await tagChip.click();
    await expect(tagChip).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("tab", { name: "Overview", exact: true }).click();
    await expect(
      page.getByRole("img", { name: /Daily spending heatmap/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: /Spending trend/ }),
    ).toBeVisible();
  });

  test("adds, pauses, and deletes a recurring rule", async ({ page }) => {
    const stamp = Date.now();
    const rule = `E2E rule ${stamp}`;
    pendingCleanup = { note: rule, categoryId: null, recurringPrefix: rule };

    await page.goto("/money");
    await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
    await page.getByRole("tab", { name: "Budgets", exact: true }).click();

    const section = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Recurring expenses" }) })
      .first();
    await section.scrollIntoViewIfNeeded();
    await section.getByLabel("Name (required)").fill(rule);
    await section.getByLabel("Amount").fill("500");
    await section.getByLabel("Day of the month").selectOption("31");
    await section.getByLabel("First month").fill(nextMonthStart());
    await section.getByRole("button", { name: "Add rule" }).click();
    await expect(section.getByText(/Rule saved/)).toBeVisible({
      timeout: 20_000,
    });

    const item = section.getByTestId("recurring-rule").filter({ hasText: rule });
    await expect(item).toBeVisible({ timeout: 20_000 });
    await item.getByRole("button", { name: "Pause" }).click();
    await expect(item.getByText(/Paused/)).toBeVisible({ timeout: 20_000 });

    page.once("dialog", (dialog) => void dialog.accept());
    await item.getByRole("button", { name: "Delete" }).click();
    await expect(
      section.getByTestId("recurring-rule").filter({ hasText: rule }),
    ).toHaveCount(0, { timeout: 20_000 });
  });

  test("Today shows the pulse and the daily limit", async ({ page }) => {
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
    await expect(page.getByText("Safe to spend today")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      page.getByText(/tasks left|No tasks planned|Today is clear/),
    ).toBeVisible();
  });
});
