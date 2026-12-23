import { expect, test, type Page } from "@playwright/test";

import { OWNER_EMAIL, OWNER_PASSWORD } from "./helpers/auth";

const skip =
  process.env.PHASE9_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

const GOAL_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const ITEM_ID = "55555555-5555-4555-8555-555555555555";

type SseEvent = Record<string, unknown>;

function sse(events: SseEvent[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

function askButton(page: Page) {
  return page.getByRole("button", { name: "Ask goals assistant" });
}

function chatDialog(page: Page) {
  return page.getByRole("dialog", { name: "Goals assistant" });
}

function chatInput(page: Page) {
  return page.getByLabel("Message the goals assistant");
}

async function loginOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER_EMAIL);
  await page.getByLabel("Password").fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today/, { timeout: 40_000 });
}

async function sendText(page: Page, text: string) {
  await chatInput(page).fill(text);
  await chatInput(page).press("Enter");
}

test.describe("Chat experience", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(skip, "Supabase owner required");

  test("shows diff rows, markdown, follow-ups, copy and undo", async ({ page }) => {
    let call = 0;
    const undoBodies: Array<Record<string, unknown>> = [];
    const undoPayload = { kind: "remove", table: "goals", ids: [GOAL_ID] };
    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.kind === "undo") {
        undoBodies.push(body);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            result: { status: "undone", message: "Undid: removed the goal." },
          }),
        });
        return;
      }
      call += 1;
      if (call === 1) {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([
            { type: "stage", stage: "thinking" },
            {
              type: "delta",
              text: "Updating **your goal** now.\n- First step\n- Second step",
            },
            { type: "stage", stage: "applying", count: 2 },
            {
              type: "action",
              result: {
                action: {
                  type: "update_goal",
                  goalId: GOAL_ID,
                  title: "Learn Rust fast",
                },
                status: "applied",
                message: "Updated goal “Learn Rust fast”",
                goalId: GOAL_ID,
                changes: [
                  { label: "Title", from: "Learn Rust", to: "Learn Rust fast" },
                ],
                undo: undoPayload,
              },
            },
            {
              type: "action",
              result: {
                action: {
                  type: "update_goal_item",
                  itemId: ITEM_ID,
                  status: "done",
                },
                status: "applied",
                message: "Marked “Read the book” as Done",
                goalId: GOAL_ID,
                itemId: ITEM_ID,
                changes: [
                  { label: "Status", from: "Not started", to: "Done" },
                ],
                undo: {
                  kind: "columns",
                  table: "goal_items",
                  id: ITEM_ID,
                  previous: {
                    status: "not_started",
                    status_changed_at: "2026-12-01T00:00:00Z",
                  },
                },
              },
            },
            {
              type: "done",
              model: "fake-free",
              actionBlock:
                '```action\n[{"type":"update_goal","goalId":"g1","title":"Learn Rust fast"}]\n```',
            },
          ]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "Sure, adding more." },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    await loginOwner(page);
    await page.goto("/goals");
    await askButton(page).click();
    const dialog = chatDialog(page);
    await sendText(page, "Update my goal");

    await expect(dialog.locator("strong", { hasText: "your goal" })).toBeVisible();
    await expect(dialog.getByText("First step", { exact: true })).toBeVisible();
    const cards = dialog.getByTestId("chat-action-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText(
      "Title: Learn Rust → Learn Rust fast",
    );
    await expect(cards.nth(1)).toContainText("Status: Not started → Done");

    await expect(
      dialog.getByRole("button", { name: "Mark next sub-goal done" }),
    ).toBeVisible();

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await dialog.getByRole("button", { name: "Copy reply" }).click();
    await expect(dialog.getByText("Copied", { exact: true })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("Updating **your goal** now.");
    await expect(
      dialog.getByRole("button", { name: "Copy action" }),
    ).toBeVisible();

    const undoButton = cards.first().getByRole("button", { name: /Undo/ });
    await expect(undoButton).toBeVisible();
    await undoButton.click();
    await expect(cards.first()).toHaveAttribute("data-status", "undone");
    await expect(cards.first()).toContainText("Undid: removed the goal.");
    expect(undoBodies[0]).toMatchObject({ kind: "undo", undo: undoPayload });

    await dialog
      .getByRole("button", { name: "Mark next sub-goal done" })
      .click();
    await expect(dialog.getByText("Sure, adding more.")).toBeVisible();
  });

  test("retries after an error, edits a message and keeps the chat on reload", async ({
    page,
  }) => {
    const requests: Array<Record<string, unknown>> = [];
    let mode: "error" | "first" | "edited" = "error";
    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      requests.push(body);
      if (mode === "error") {
        mode = "first";
        await route.fulfill({
          status: 429,
          contentType: "text/event-stream",
          body: sse([{ type: "error", code: "rate_limited" }, { type: "done" }]),
        });
        return;
      }
      if (mode === "first") {
        mode = "edited";
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([
            { type: "delta", text: "First answer." },
            { type: "done", model: "fake-free" },
          ]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "Edited answer." },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    await loginOwner(page);
    await page.goto("/goals");
    await askButton(page).click();
    const dialog = chatDialog(page);

    await sendText(page, "My first question");
    await expect(dialog.getByRole("alert")).toHaveText("Hourly AI limit reached.");
    await dialog.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(dialog.getByText("First answer.")).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.text).toBe("My first question");
    expect(requests[1]?.history).toEqual([]);

    await dialog.getByRole("button", { name: "Edit message" }).click();
    await expect(chatInput(page)).toHaveValue("My first question");
    await expect(
      dialog.getByText("Editing your message. Send to replace it."),
    ).toBeVisible();
    await chatInput(page).fill("My better question");
    await chatInput(page).press("Enter");
    await expect(dialog.getByText("Edited answer.")).toBeVisible();
    await expect(dialog.getByText("First answer.")).toHaveCount(0);
    expect(requests[2]?.text).toBe("My better question");
    expect(requests[2]?.history).toEqual([]);

    await chatInput(page).fill("draft for later");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await askButton(page).click();
    await expect(chatInput(page)).toHaveValue("draft for later");

    await page.waitForTimeout(400);
    await page.reload();
    const restored = chatDialog(page);
    await expect(restored).toBeVisible();
    await expect(restored.getByText("Edited answer.")).toBeVisible();
    await expect(chatInput(page)).toHaveValue("draft for later");
  });

  test("expands the chat panel on desktop", async ({ page }) => {
    await loginOwner(page);
    await page.goto("/goals");
    await askButton(page).click();
    const dialog = chatDialog(page);
    await expect(dialog).toBeVisible();
    const before = await dialog.boundingBox();
    await dialog.getByRole("button", { name: "Expand chat" }).click();
    const after = await dialog.boundingBox();
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect((after?.width ?? 0) - (before?.width ?? 0)).toBeGreaterThan(100);
    await expect(
      dialog.getByRole("button", { name: "Make chat smaller" }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Make chat smaller" }).click();
  });
});
