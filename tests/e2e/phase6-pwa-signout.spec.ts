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

test.describe("Phase 6 PWA privacy", () => {
  test.describe.configure({ timeout: 90_000 });
  test.skip(skip, "Supabase owner required");

  test("sign-out removes cached pages before another session can read them", async ({
    page,
    context,
  }) => {
    const goalTitle = `E2E Privacy ${Date.now()}`;
    let created = false;

    try {
      await signInOwner(page);
      await page.goto("/goals");
      await page.getByRole("button", { name: "New goal" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Name").fill(goalTitle);
      await dialog.getByRole("button", { name: "Create goal" }).click();
      await expect(dialog).toBeHidden();
      created = true;
      await page.getByRole("link", { name: goalTitle }).first().click();
      await expect(
        page.getByRole("heading", { name: goalTitle }),
      ).toBeVisible({ timeout: 20_000 });

      await page.waitForFunction(async () => {
        if (!("serviceWorker" in navigator)) return false;
        const registration = await navigator.serviceWorker.ready;
        return Boolean(registration.active);
      });
      await page.reload();
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

      await page.waitForFunction(
        async (title) => {
          const keys = await caches.keys();
          for (const key of keys.filter((name) =>
            name.startsWith("dayboard-shell-"),
          )) {
            const cache = await caches.open(key);
            for (const request of await cache.keys()) {
              const response = await cache.match(request);
              if (response && (await response.text()).includes(title)) return true;
            }
          }
          return false;
        },
        goalTitle,
        { timeout: 20_000 },
      );

      await page.getByRole("link", { name: "Settings" }).click();
      await page.getByRole("button", { name: "Sign out" }).click();
      await page
        .getByTestId("sign-out-confirm")
        .getByRole("button", { name: "Confirm" })
        .click();
      await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });

      await expect
        .poll(() =>
          page.evaluate(async () =>
            (await caches.keys()).filter((name) =>
              name.startsWith("dayboard-shell-"),
            ),
          ),
        )
        .toEqual([]);

      await context.setOffline(true);
      await page.goto("/goals");
      await expect(page.getByText(/You.re offline/)).toBeVisible({
        timeout: 15_000,
      });
      const offlineText = await page.locator("body").innerText();
      expect(offlineText).not.toContain(goalTitle);

      await context.setOffline(false);
      await signInOwner(page);
      await page.goto("/goals");
      await expect(
        page.getByRole("link", { name: goalTitle }).first(),
      ).toBeVisible({ timeout: 15_000 });
    } finally {
      await context.setOffline(false).catch(() => undefined);
      if (created) await cleanupGoal(page, goalTitle);
      await deleteGoalsByTitles([goalTitle]);
    }
  });
});
