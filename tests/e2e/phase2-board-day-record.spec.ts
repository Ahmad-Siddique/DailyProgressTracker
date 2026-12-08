import { expect, test } from "@playwright/test";
import { signInOwner, waitForSettingsReady } from "./helpers/auth";
import {
  deleteDaySubmission,
  deleteTasksByTitles,
  getFineFields,
  hasAdminClient,
  restoreFineFields,
  seedTask,
} from "./helpers/test-data";

const skip =
  process.env.PHASE2_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

test.describe("Board day record", () => {
  test.skip(skip, "Needs Supabase (unset SUPABASE_SKIP)");
  test.describe.configure({ timeout: 120_000 });

  test.beforeEach(async ({ page }) => {
    await signInOwner(page);
  });

  test("submits and reloads a frozen day record with mandatory counts", async ({
    page,
  }) => {
    if (!hasAdminClient()) test.skip(true, "Needs SUPABASE_SECRET_KEY");
    const date = "2030-01-15";
    const stamp = Date.now();
    const situation = `E2E situation ${stamp}`;
    const doneTitle = `Day record done ${stamp}`;
    const openMandatoryTitle = `Day record mandatory ${stamp}`;
    const openOtherTitle = `Day record other ${stamp}`;
    const titles = [doneTitle, openMandatoryTitle, openOtherTitle];

    await deleteDaySubmission(date);
    await deleteTasksByTitles(titles);

    const doneId = await seedTask({
      title: doneTitle,
      localDate: date,
      status: "done",
      mandatory: true,
      completedAt: `${date}T12:00:00Z`,
    });
    const openMandatoryId = await seedTask({
      title: openMandatoryTitle,
      localDate: date,
      status: "todo",
      mandatory: true,
    });
    const openOtherId = await seedTask({
      title: openOtherTitle,
      localDate: date,
      status: "todo",
    });

    try {
      if (!doneId || !openMandatoryId || !openOtherId) {
        test.skip(true, "Could not seed board day tasks");
      }

      await page.goto("/board");
      await page.getByRole("tab", { name: "Day record" }).click();
      await expect(page.getByRole("heading", { name: "Day record" })).toBeVisible();
      await page.getByLabel("Date").fill(date);

      const counts = page.getByTestId("day-counts");
      await expect(counts.getByText("1 done · 1 left")).toBeVisible({
        timeout: 20_000,
      });
      await expect(counts.getByText("0 done · 1 left")).toBeVisible();

      await page.getByLabel("Situation (how the day went)").fill(situation);
      await page
        .getByRole("button", { name: /Submit day record|Update day record/ })
        .click();
      await expect(page.getByText("Day record saved.")).toBeVisible({
        timeout: 20_000,
      });

      await expect(counts.getByText("1 done · 1 left")).toBeVisible();
      await expect(page.getByText(doneTitle)).toBeVisible();
      await expect(page.getByText(openMandatoryTitle)).toBeVisible();
      await expect(page.getByText(openOtherTitle)).toBeVisible();
      await expect(
        page.getByRole("listitem").getByText("Mandatory", { exact: true }),
      ).toHaveCount(2);

      await page.reload();
      await page.getByRole("tab", { name: "Day record" }).click();
      await page.getByLabel("Date").fill(date);
      await expect(page.getByLabel("Situation (how the day went)")).toHaveValue(
        situation,
        { timeout: 20_000 },
      );
      await expect(page.getByTestId("day-counts")).toContainText(
        "1 done · 1 left",
      );
      await expect(page.getByText(doneTitle)).toBeVisible();
    } finally {
      await deleteTasksByTitles(titles);
      await deleteDaySubmission(date);
    }
  });

  test("saves fine rates and switches the fine period", async ({ page }) => {
    if (!hasAdminClient()) test.skip(true, "Needs SUPABASE_SECRET_KEY");
    const original = await getFineFields();

    await waitForSettingsReady(page);
    await expect(page.getByText("Missed-task fines")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save fines", exact: true }),
    ).toBeVisible();
    for (const label of ["Today", "This week", "This month", "This year", "All time"]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    await expect(page.getByTestId("fine-total")).toBeVisible();

    if (!original) test.skip(true, "Fine columns are not migrated yet");

    try {
      const mandatory = page.getByLabel("Fine per missed mandatory task");
      const other = page.getByLabel("Fine per missed other task");
      await mandatory.fill("12.50");
      await other.fill("7.00");
      await page.getByRole("button", { name: "Save fines" }).click();
      await expect(page.getByText("Fines saved.")).toBeVisible({
        timeout: 20_000,
      });

      await page.reload();
      await expect(page.getByLabel("Fine per missed mandatory task")).toHaveValue(
        "12.50",
        { timeout: 20_000 },
      );
      await expect(page.getByLabel("Fine per missed other task")).toHaveValue(
        "7.00",
      );

      for (const label of ["Today", "This week", "This month", "This year", "All time"]) {
        const button = page.getByRole("button", { name: label, exact: true });
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("fine-total")).toContainText(/PKR [\d,]+\.\d{2}/);
      }
    } finally {
      if (original) await restoreFineFields(original);
    }
  });
});
