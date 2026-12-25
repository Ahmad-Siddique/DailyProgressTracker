import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { signInOwner } from "./helpers/auth";
import {
  deleteGoalsByTitles,
  deleteTasksByTitles,
} from "./helpers/test-data";

const createdTaskTitles: string[] = [];
const createdGoalTitles: string[] = [];

const skip =
  process.env.PHASE7_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

async function noPageOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function expectInsideViewport(page: Page, locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  const viewport = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect(box.y + box.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
}

async function expectTouchTarget(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
}

test.describe("Phase 7 mobile UI", () => {
  test.describe.configure({ timeout: 90_000 });
  test.skip(skip, "Supabase owner required");

  test.afterEach(async () => {
    await deleteTasksByTitles(createdTaskTitles.splice(0));
    await deleteGoalsByTitles(createdGoalTitles.splice(0));
  });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const style = document.createElement("style");
      style.textContent =
        "*,*::before,*::after{animation:none!important;transition:none!important}";
      const add = () => document.head?.appendChild(style);
      if (document.head) add();
      else document.addEventListener("DOMContentLoaded", add);
    });
    await signInOwner(page);
  });

  test("routes have no horizontal overflow at 360px", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    for (const route of ["/today", "/board", "/goals", "/money", "/review"]) {
      await page.goto(route);
      await expect(page.getByRole("link", { name: "Today" }).first()).toBeVisible();
      await noPageOverflow(page);
    }
  });

  test("Quick Add fits, traps focus and restores it", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/today");
    const trigger = page.getByRole("button", { name: "Quick Add" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Quick Add" });
    await expect(dialog).toBeVisible();
    await expectInsideViewport(page, dialog);
    for (const name of ["Task", "Goal item", "Expense", "Contribution"]) {
      const button = dialog.getByRole("button", { name });
      await expectInsideViewport(page, button);
      await expectTouchTarget(button);
    }

    await dialog.getByRole("button", { name: "Expense" }).click();
    const amount = dialog.getByLabel("Amount");
    await expectInsideViewport(page, amount);
    await expectInsideViewport(
      page,
      dialog.getByRole("button", { name: "Save", exact: true }),
    );
    await expectTouchTarget(
      dialog.getByRole("button", { name: "Save", exact: true }),
    );
    await amount.fill("12.50");

    expect(
      await page.evaluate(() => document.body.style.position),
    ).toBe("fixed");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => document.body.style.position)).not.toBe(
      "fixed",
    );
  });

  test("More sheet stays above the tab bar and closes with Escape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/today");
    const more = page.getByRole("button", { name: "More" });
    await more.click();
    const sheet = page.getByRole("dialog", { name: "More destinations" });
    await expect(sheet).toBeVisible();
    await expectInsideViewport(page, sheet);
    await expectTouchTarget(sheet.getByRole("link", { name: "Settings" }));
    await expectTouchTarget(sheet.getByRole("link", { name: "Export" }));
    const nav = page.getByRole("navigation", { name: "Primary" });
    const [sheetBox, navBox] = await Promise.all([
      sheet.boundingBox(),
      nav.boundingBox(),
    ]);
    expect(sheetBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    if (sheetBox && navBox) {
      expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(navBox.y + 1);
    }
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
  });

  test("browser Back closes Quick Add without leaving the route", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/today");
    await page.getByRole("button", { name: "Quick Add" }).click();
    const dialog = page.getByRole("dialog", { name: "Quick Add" });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(dialog).toBeHidden();
    expect(new URL(page.url()).pathname).toBe("/today");
  });

  test("Quick Add keeps its Save action reachable at 412px and in landscape", async ({
    page,
  }) => {
    for (const viewport of [
      { width: 412, height: 915 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/today");
      await page.getByRole("button", { name: "Quick Add" }).click();
      const dialog = page.getByRole("dialog", { name: "Quick Add" });
      await expect(dialog).toBeVisible();
      await expectInsideViewport(page, dialog);
      await expect(dialog.getByRole("button", { name: "Save" })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });

  test("AI sheet is full height above the tab bar and survives a keyboard-sized viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/money");
    const panel = page.getByRole("dialog", { name: "Dayboard AI" });
    await expect(panel).toBeHidden();
    await page.getByRole("button", { name: "Ask AI", exact: true }).click();
    await expect(panel).toBeVisible();
    await expectInsideViewport(page, panel);
    await expect(panel.getByLabel("Draft message")).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Primary" });
    const [panelBox, navBox] = await Promise.all([
      panel.boundingBox(),
      nav.boundingBox(),
    ]);
    expect(panelBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    if (panelBox && navBox) {
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(navBox.y + 1);
    }

    await page.setViewportSize({ width: 390, height: 420 });
    await expect(panel.getByLabel("Draft message")).toBeVisible();
    await expectInsideViewport(page, panel.getByLabel("Draft message"));
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("AI scope chips and range buttons are tappable at 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/money");
    await page.getByRole("button", { name: "Ask AI", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Dayboard AI" });
    await expect(panel).toBeVisible();

    // "Ask AI" on Money starts with finance already in scope, so the chip and
    // the range buttons are on screen.
    const removeFinance = panel.getByRole("button", {
      name: /^Remove Finance/,
    });
    await expectTouchTarget(removeFinance);
    await expectInsideViewport(page, removeFinance);
    const threeMonths = panel.getByRole("button", {
      name: "3 mo",
      exact: true,
    });
    await expectTouchTarget(threeMonths);
    await expectInsideViewport(page, threeMonths);
    await threeMonths.click();
    const financeChip = panel
      .locator("span")
      .filter({ hasText: /^Finance ·/ })
      .last();
    await expect(financeChip).toBeVisible();
    await expectInsideViewport(page, financeChip);
    await noPageOverflow(page);

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("goal form max-height, Escape and focus return work on a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/goals");
    const opener = page.getByRole("button", { name: "New goal" }).first();
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "New goal" });
    await expect(dialog).toBeVisible();
    await expectInsideViewport(page, dialog);
    await dialog.getByLabel("Name").fill("Mobile layout check");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("budget editing is a phone card, not a horizontal table", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/money");
    await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
    await page.getByRole("tab", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("money-entry-form")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("tab", { name: "Budgets", exact: true }).click();
    const budget = page.locator('[data-testid="budget-item"]:visible').first();
    if (!(await budget.isVisible().catch(() => false))) {
      test.skip(true, "Owner has no expense categories");
    }
    await budget.scrollIntoViewIfNeeded();
    await expectInsideViewport(page, budget);
    await expectInsideViewport(page, budget.getByRole("textbox"));
    await expectInsideViewport(
      page,
      budget.getByRole("button", { name: "Save", exact: true }),
    );
    await noPageOverflow(page);
  });

  test("Board Move menu escapes the card and stays in the viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const title = `Mobile menu ${Date.now()}`;
    createdTaskTitles.push(title);
    await page.goto("/today");
    await page.getByRole("button", { name: "Quick Add" }).click();
    const quickAdd = page.getByRole("dialog", { name: "Quick Add" });
    await quickAdd.getByLabel("Title").fill(title);
    await expect(quickAdd.getByTestId("task-time-preview")).toBeVisible({
      timeout: 15_000,
    });
    await quickAdd.getByRole("button", { name: "Save", exact: true }).click();
    await expect(quickAdd).toBeHidden();

    await page.goto("/board");
    const card = page
      .locator("article[data-task-id]")
      .filter({ hasText: title })
      .first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.getByRole("button", { name: `Move ${title}` }).click();
    const menu = page.getByRole("menu", { name: `Move ${title}` });
    await expect(menu).toBeVisible();
    await expectInsideViewport(page, menu);
    const cardBox = await card.boundingBox();
    const menuBox = await menu.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(menuBox).not.toBeNull();
    if (cardBox && menuBox) {
      expect(menuBox.y).toBeGreaterThan(cardBox.y);
    }
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();

    await card.locator("h3").click();
    const edit = page.getByRole("dialog", { name: "Edit task" });
    await expect(edit).toBeVisible();
    page.once("dialog", (confirm) => void confirm.accept());
    await edit.getByRole("button", { name: "Delete task" }).click();
    await expect(edit).toBeHidden({ timeout: 20_000 });
  });

  test("goal item controls fit at 320px and its menu is portaled", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const goalTitle = `Mobile checklist ${Date.now()}`;
    createdGoalTitles.push(goalTitle);
    const itemTitle = "Frame a deliberately long checklist item title";
    let created = false;

    try {
      await page.goto("/goals");
      await page.getByRole("button", { name: "New goal" }).click();
      const form = page.getByRole("dialog", { name: "New goal" });
      await form.getByLabel("Name").fill(goalTitle);
      await form.getByRole("button", { name: "Create goal" }).click();
      await expect(form).toBeHidden();
      created = true;

      // The fixed tab bar sits on the last card's edge at 320px. Centre the
      // link first, so the click cannot land under the bar.
      const goalLink = page.getByRole("link", { name: goalTitle }).first();
      await goalLink.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await goalLink.click();
      await page.getByLabel("Add sub-goal").fill(itemTitle);
      await page
        .getByRole("button", { name: "Add sub-goal", exact: true })
        .click();
      await expect(
        page.getByRole("checkbox", { name: `Mark ${itemTitle} done` }),
      ).toBeVisible({ timeout: 20_000 });

      for (const control of [
        page.getByRole("button", { name: `Drag ${itemTitle}` }),
        page.getByRole("checkbox", { name: `Mark ${itemTitle} done` }),
        page.getByLabel(`Status for ${itemTitle}`),
        page.getByRole("button", { name: `Move ${itemTitle} up` }),
        page.getByRole("button", { name: `Move ${itemTitle} down` }),
      ]) {
        await control.scrollIntoViewIfNeeded();
        await expectTouchTarget(control);
        await expectInsideViewport(page, control);
      }
      const itemTitleButton = page.getByTitle("Rename").filter({ hasText: itemTitle });
      await itemTitleButton.scrollIntoViewIfNeeded();
      await expectInsideViewport(page, itemTitleButton);
      await noPageOverflow(page);

      const more = page.getByRole("button", {
        name: `More actions for ${itemTitle}`,
      });
      await more.scrollIntoViewIfNeeded();
      await expectTouchTarget(more);
      await more.click();
      const menu = page.getByRole("menu", {
        name: `More actions for ${itemTitle}`,
      });
      await expect(menu).toBeVisible();
      await expectInsideViewport(page, menu);
      await menu.getByRole("menuitem", { name: "Rename" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit sub-goal" });
      await expect(dialog).toBeVisible();
      await expectInsideViewport(page, dialog);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    } finally {
      if (created) {
        page.once("dialog", (confirm) => void confirm.accept());
        await page
          .getByRole("main")
          .getByRole("button", { name: "Delete", exact: true })
          .first()
          .click({ timeout: 5_000 })
          .catch(() => undefined);
      }
    }
  });

  test("axe has no serious findings on Quick Add and AI", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/today");
    await page.getByRole("button", { name: "Quick Add" }).click();
    await expect(
      page.getByRole("dialog", { name: "Quick Add" }),
    ).toBeVisible();
    const quickAdd = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Quick Add"]')
      .analyze();
    expect(
      quickAdd.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      ),
    ).toEqual([]);
    await page.keyboard.press("Escape");

    await page.goto("/money");
    await page.getByRole("button", { name: "Ask AI", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Dayboard AI" }),
    ).toBeVisible();
    const ai = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Dayboard AI"]')
      .analyze();
    expect(
      ai.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      ),
    ).toEqual([]);
  });
});
