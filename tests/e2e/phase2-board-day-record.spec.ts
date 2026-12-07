import { expect, test } from "@playwright/test";
import { signInOwner } from "./helpers/auth";

const skip =
  process.env.PHASE2_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

test.describe("Board day record", () => {
  test.skip(skip, "Needs Supabase (unset SUPABASE_SKIP)");

  test.beforeEach(async ({ page }) => {
    await signInOwner(page);
  });

  test("submit and reload day record with completed task", async ({ page }) => {
    const title = `Day record ${Date.now()}`;
    const situation = `E2E situation ${Date.now()}`;

    await page.goto("/board");
    await page.getByRole("tab", { name: "Live board" }).waitFor();

    await page.getByRole("button", { name: "Quick Add" }).click();
    await page.getByLabel("Title").fill(title);
    await page.getByRole("button", { name: "Save" }).click();
    const card = page.locator("article", { hasText: title });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: `Move ${title}` }).click();
    await page.getByRole("menuitem", { name: "Done" }).click();
    await expect(
      page.locator('section[aria-labelledby="col-done"]').locator("article", {
        hasText: title,
      }),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: "Day record" }).click();
    await expect(page.getByRole("heading", { name: "Day record" })).toBeVisible();
    await expect(page.getByLabel("Date")).toBeVisible();

    await page.getByLabel("Situation (how the day went)").fill(situation);
    await page.getByRole("button", { name: /Submit day record|Update day record/ }).click();
    await expect(page.getByText("Day record saved.")).toBeVisible({
      timeout: 15_000,
    });
    const dayItem = page
      .getByText(title)
      .first()
      .locator("xpath=ancestor::div[contains(@class,'db-surface')]");
    await expect(dayItem).toBeVisible();
    await expect(dayItem.getByText("Done", { exact: true })).toBeVisible();

    await page.reload();
    await page.getByRole("tab", { name: "Day record" }).click();
    await expect(page.getByLabel("Situation (how the day went)")).toHaveValue(
      situation,
    );
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Last submitted/)).toBeVisible();
  });
});