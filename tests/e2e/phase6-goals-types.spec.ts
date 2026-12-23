import { expect, test, type Page } from "@playwright/test";
import { signInOwner } from "./helpers/auth";
import { deleteGoalsByTitles } from "./helpers/test-data";

const skip =
  process.env.PHASE6_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

async function cleanupGoal(page: Page, title: string) {
  if (!/\/goals\/[^/]+$/.test(new URL(page.url()).pathname)) {
    await page.goto("/goals");
    const link = page.getByRole("link", { name: title }).first();
    if (!(await link.isVisible().catch(() => false))) return;
    await link.click();
  }
  try {
    page.once("dialog", (confirm) => void confirm.accept());
    await page
      .getByRole("main")
      .getByRole("button", { name: "Delete", exact: true })
      .first()
      .click({ timeout: 5_000 });
    await expect(page).toHaveURL(/\/goals$/, { timeout: 10_000 });
  } catch {
    // Best-effort cleanup; the assertion failure is the useful one.
  }
}

test.describe("Phase 6 typed goals", () => {
  test.describe.configure({ timeout: 60_000 });
  test.skip(skip, "Supabase owner required");

  test.beforeEach(async ({ page }) => {
    await signInOwner(page);
  });

  test("money goal tracks contributions and survives reload", async ({ page }) => {
    const goalTitle = `E2E Bike ${Date.now()}`;
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    let created = false;

    try {
      await page.goto("/goals");
      await page.getByRole("button", { name: "New goal" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Money", exact: true }).click();
      await dialog.getByLabel("Name").fill(goalTitle);
      await dialog.getByLabel("Target amount").fill("1200");
      await dialog.getByLabel("Already saved (optional)").fill("200");
      await dialog.getByRole("button", { name: "Create goal" }).click();
      await expect(dialog).toBeHidden();

      created = true;
      await page.getByRole("link", { name: goalTitle }).first().click();
      await expect(page.getByRole("heading", { name: goalTitle })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId("goal-progress")).toContainText("200", {
        timeout: 20_000,
      });
      await expect(page.getByTestId("goal-progress")).toContainText("1,200");
      await expect(
        page.getByRole("main").getByText("Money", { exact: true }).first(),
      ).toBeVisible();

      await page.getByLabel("Amount", { exact: true }).fill("100");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByTestId("goal-progress")).toContainText("300", {
        timeout: 20_000,
      });
      await page.reload();
      await expect(page.getByTestId("goal-progress")).toContainText("300", {
        timeout: 20_000,
      });
      await expect(page.getByTestId("goal-progress")).toContainText("1,200");

      await page.goto("/goals");
      await page.getByRole("button", { name: /^Money\s+\d+$/ }).click();
      await expect(page.getByRole("link", { name: goalTitle })).toBeVisible();
      expect(pageErrors).toEqual([]);
    } finally {
      if (created) await cleanupGoal(page, goalTitle);
      await deleteGoalsByTitles([goalTitle]);
    }
  });

  test("project goal checklist completes and survives reload", async ({ page }) => {
    const goalTitle = `E2E Project ${Date.now()}`;
    const itemTitle = "Frame";
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    let created = false;

    try {
      await page.goto("/goals");
      await page.getByRole("button", { name: "New goal" }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("button", { name: "Project", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await dialog.getByLabel("Name").fill(goalTitle);
      await dialog.getByRole("button", { name: "Create goal" }).click();
      await expect(dialog).toBeHidden();

      created = true;
      await page.getByRole("link", { name: goalTitle }).first().click();
      await page.getByLabel("Add sub-goal").fill(itemTitle);
      await page
        .getByRole("button", { name: "Add sub-goal", exact: true })
        .click();
      await expect(
        page.getByRole("checkbox", { name: `Mark ${itemTitle} done` }),
      ).toBeVisible();
      await page.getByRole("checkbox", { name: `Mark ${itemTitle} done` }).click();
      await expect(page.getByTestId("goal-progress")).toContainText(
        "1 of 1 (100%)",
        { timeout: 20_000 },
      );
      await page.reload();
      await expect(page.getByTestId("goal-progress")).toContainText(
        "1 of 1 (100%)",
        { timeout: 20_000 },
      );
      await expect(
        page.getByRole("checkbox", { name: `Mark ${itemTitle} not started` }),
      ).toBeVisible();
      expect(pageErrors).toEqual([]);
    } finally {
      if (created) await cleanupGoal(page, goalTitle);
      await deleteGoalsByTitles([goalTitle]);
    }
  });

  test("habit goal shows sub-goals added on its detail page", async ({
    page,
  }) => {
    const goalTitle = `E2E Habit ${Date.now()}`;
    const itemTitle = "Buy power bank";
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    let created = false;

    try {
      await page.goto("/goals");
      await page.getByRole("button", { name: "New goal" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Habit", exact: true }).click();
      await dialog.getByLabel("Name").fill(goalTitle);
      await dialog.getByRole("button", { name: "Create goal" }).click();
      await expect(dialog).toBeHidden();

      created = true;
      await page.getByRole("link", { name: goalTitle }).first().click();
      await expect(
        page.getByRole("heading", { name: goalTitle }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        page.getByRole("heading", { name: "Sub-goals (0)" }),
      ).toBeVisible();
      await page.getByLabel("Add sub-goal").fill(itemTitle);
      await page
        .getByRole("button", { name: "Add sub-goal", exact: true })
        .click();
      await expect(
        page.getByRole("checkbox", { name: `Mark ${itemTitle} done` }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        page.getByRole("heading", { name: "Sub-goals (1)" }),
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole("checkbox", { name: `Mark ${itemTitle} done` }),
      ).toBeVisible({ timeout: 20_000 });
      expect(pageErrors).toEqual([]);
    } finally {
      if (created) await cleanupGoal(page, goalTitle);
      await deleteGoalsByTitles([goalTitle]);
    }
  });
});
