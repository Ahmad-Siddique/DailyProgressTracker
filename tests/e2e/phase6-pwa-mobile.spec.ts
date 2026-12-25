import { expect, test, type Locator, type Page } from "@playwright/test";

import { signInOwner } from "./helpers/auth";

const skip =
  process.env.PHASE6_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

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
  expect(box.x + box.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
}

async function expectTouchTarget(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  // Layout can report 43.999998 for a 44px rule; allow that rounding.
  expect(box.height).toBeGreaterThanOrEqual(43.5);
  expect(box.width).toBeGreaterThanOrEqual(43.5);
}

/** iOS zooms the page when a focused field renders below 16px. */
async function expectNoInputZoom(locator: Locator) {
  const fontSize = await locator.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).fontSize),
  );
  expect(fontSize).toBeGreaterThanOrEqual(16);
}

async function clearWorkerState(page: Page) {
  await page
    .evaluate(async () => {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.unregister()));
      }
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("dayboard-"))
          .map((key) => caches.delete(key)),
      );
    })
    .catch(() => undefined);
}

function pngSize(body: Buffer): string {
  return `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
}

test.describe("Phase 6 PWA mobile shell", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(skip, "Supabase owner required");

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
  });

  test("manifest icons resolve at their declared sizes", async ({ request }) => {
    const manifestResponse = await request.get("/manifest.webmanifest");
    expect(manifestResponse.ok()).toBeTruthy();
    const manifest = (await manifestResponse.json()) as {
      icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };
    const icons = manifest.icons ?? [];
    expect(icons.length).toBeGreaterThan(0);
    expect(icons.some((icon) => icon.purpose?.includes("maskable"))).toBe(true);

    for (const icon of icons) {
      const response = await request.get(icon.src);
      expect(response.ok(), icon.src).toBeTruthy();
      expect(response.headers()["content-type"] ?? "").toContain("image/");
      if (icon.type === "image/png") {
        expect(pngSize(await response.body()), icon.src).toBe(icon.sizes);
      }
    }

    const loginHtml = await (await request.get("/login")).text();
    expect(loginHtml).toMatch(/rel="manifest"/i);
    const appleTag = loginHtml.match(/<link[^>]*rel="apple-touch-icon"[^>]*>/i)?.[0];
    const appleHref = appleTag?.match(/href="([^"]+)"/)?.[1];
    expect(appleHref, "apple-touch-icon link").toBeTruthy();
    const appleResponse = await request.get(appleHref!);
    expect(appleResponse.ok()).toBeTruthy();
    expect(pngSize(await appleResponse.body())).toBe("180x180");
  });

  test("update banner fits a 360px screen with tappable actions", async ({
    page,
  }) => {
    // A real second deploy is not available in the test run, so present a
    // waiting worker the way an installed update would.
    await page.addInitScript(() => {
      const worker = {
        state: "installed",
        postMessage() {},
        addEventListener() {},
      };
      const registration = {
        waiting: worker,
        installing: null,
        active: worker,
        scope: "/",
        addEventListener() {},
      };
      Object.defineProperty(navigator.serviceWorker, "register", {
        configurable: true,
        value: () => Promise.resolve(registration),
      });
    });

    await signInOwner(page);
    const banner = page.getByTestId("sw-update-banner");
    await expect(banner).toBeVisible();
    await expectInsideViewport(page, banner);
    await expectTouchTarget(banner.getByRole("button", { name: "Refresh" }));
    await expectTouchTarget(banner.getByRole("button", { name: "Later" }));
    await noPageOverflow(page);

    await banner.getByRole("button", { name: "Later" }).click();
    await expect(banner).toBeHidden();
  });

  test("a cached page still renders offline after the worker primes it", async ({
    page,
    context,
  }) => {
    await signInOwner(page);

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // The first load registers the worker; reload so the navigation request is
    // served through it and the shell cache can be populated.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect
      .poll(
        () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
        { timeout: 20_000 },
      )
      .toBe(true);

    await page.goto("/board");
    await expect(page.getByRole("heading", { name: "Board" })).toBeVisible({
      timeout: 20_000,
    });
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const keys = await caches.keys();
            const shell = keys.find((key) => key.startsWith("dayboard-shell-"));
            if (!shell) return false;
            const cache = await caches.open(shell);
            return Boolean(await cache.match("/board"));
          }),
        { timeout: 25_000 },
      )
      .toBe(true);

    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/\/board$/);
      await expect(page.getByRole("heading", { name: "Board" })).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId("offline-banner")).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole("link", { name: "Today" }).first()).toBeVisible();
      await expect(page.getByText("You’re offline")).toHaveCount(0);
      await noPageOverflow(page);
    } finally {
      await context.setOffline(false);
      await clearWorkerState(page);
    }
  });

  test("offline banner stays readable and inside the viewport", async ({
    page,
  }) => {
    await signInOwner(page);
    await page.context().setOffline(true);
    try {
      const banner = page.getByTestId("offline-banner");
      await expect(banner).toBeVisible({ timeout: 15_000 });
      await expect(banner).toContainText("Offline");
      await expectInsideViewport(page, banner);
      await noPageOverflow(page);
    } finally {
      await page.context().setOffline(false);
    }
  });

  test("Money category form is usable at 360px", async ({ page }) => {
    await signInOwner(page);
    await page.goto("/money");
    await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
    await page.getByRole("tab", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("money-entry-form")).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("tab", { name: "Setup", exact: true }).click();
    await page.getByText(/^Manage categories/).click();
    const name = page.locator("#new-category");
    await expect(name).toBeVisible();
    await expectNoInputZoom(name);
    await expectInsideViewport(page, name);

    const kind = page.getByLabel("Category kind");
    await expectNoInputZoom(kind);
    await expectTouchTarget(kind);

    const add = page.getByRole("button", { name: "Add", exact: true });
    await expectInsideViewport(page, add);
    await expectTouchTarget(add);

    const remove = page.getByRole("button", { name: /^Archive / }).first();
    if (await remove.isVisible().catch(() => false)) {
      await expectTouchTarget(remove);
    }
    await noPageOverflow(page);
  });

  test("Money account form is usable at 360px", async ({ page }) => {
    await signInOwner(page);
    await page.goto("/money");
    await page.getByRole("tab", { name: "Setup", exact: true }).click();
    const form = page
      .locator("form")
      .filter({ has: page.getByRole("button", { name: "Add account" }) });
    await expect(form).toBeVisible({ timeout: 20_000 });

    const name = form.getByRole("textbox");
    await expectNoInputZoom(name);
    await expectInsideViewport(page, name);
    await expectTouchTarget(name);

    const currency = form.getByRole("combobox");
    await expectNoInputZoom(currency);
    await expectInsideViewport(page, currency);
    await expectTouchTarget(currency);

    const add = form.getByRole("button", { name: "Add account" });
    await expectInsideViewport(page, add);
    await expectTouchTarget(add);
    await noPageOverflow(page);
  });
});
