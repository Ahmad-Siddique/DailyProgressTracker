import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { signInOwner } from "./helpers/auth";
import {
  createTestBoard,
  deleteBoardById,
  listActiveBoards,
} from "./helpers/test-data";

const skip =
  process.env.PHASE8_E2E_SKIP === "1" || process.env.SUPABASE_SKIP === "1";

const TASK_ID = "11111111-1111-4111-8111-111111111111";
const TASK_ID_2 = "33333333-3333-4333-8333-333333333333";

type SseEvent = Record<string, unknown>;

function sse(events: SseEvent[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

function askButton(page: Page) {
  return page.getByRole("button", { name: "Ask board assistant" });
}

function chatDialog(page: Page) {
  return page.getByRole("dialog", { name: "Board assistant" });
}

function chatInput(page: Page) {
  return page.getByLabel("Message the board assistant");
}

async function openChat(page: Page) {
  await page.goto("/board");
  await page.waitForURL(/\/board\?board=/);
  await expect(askButton(page)).toBeVisible();
  await askButton(page).click();
  await expect(chatDialog(page)).toBeVisible();
}

async function sendText(page: Page, text: string) {
  await chatInput(page).fill(text);
  await chatInput(page).press("Enter");
}

test.describe("Phase 8 board assistant", () => {
  test.describe.configure({ timeout: 90_000 });
  test.skip(skip, "Supabase owner required");

  const createdBoards: string[] = [];

  test.afterEach(async () => {
    for (const id of createdBoards.splice(0)) {
      await deleteBoardById(id);
    }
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

  test("opens from the Board tab, streams a reply and shows an action card", async ({
    page,
  }) => {
    const requests: Array<Record<string, unknown>> = [];
    let call = 0;
    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      requests.push(body);
      call += 1;
      if (call === 1) {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([
            { type: "delta", text: "Adding " },
            { type: "delta", text: "that task now." },
            {
              type: "action",
              result: {
                action: {
                  type: "create_task",
                  boardId: null,
                  title: "Buy milk",
                },
                status: "applied",
                message: "Added “Buy milk” to 🗂️ Everyday · Backlog",
                taskId: TASK_ID,
                boardId: null,
                boardName: null,
              },
            },
            {
              type: "done",
              model: "fake-free",
              actionBlock:
                '```action\n[{"type":"create_task","title":"Buy milk"}]\n```',
            },
          ]),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([
            { type: "delta", text: "You are welcome." },
            { type: "done", model: "fake-free" },
          ]),
        });
      }
    });

    await openChat(page);
    const dialog = chatDialog(page);
    for (const name of [
      "Add a task",
      "New goal",
      "New board",
      "Move a task",
      "Plan my day",
    ]) {
      await expect(dialog.getByRole("button", { name })).toBeVisible();
    }

    await dialog.getByRole("button", { name: "Add a task" }).click();
    await expect(chatInput(page)).toHaveValue("Add a task: ");

    await sendText(page, "Add buy milk");
    await expect(dialog.getByText("Add buy milk", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Adding that task now.")).toBeVisible();
    const card = dialog.getByTestId("chat-action-card");
    await expect(card).toHaveAttribute("data-status", "applied");
    await expect(card).toContainText("Added “Buy milk”");

    expect(requests[0]).toMatchObject({
      kind: "message",
      text: "Add buy milk",
      history: [],
    });
    expect(typeof requests[0]?.currentBoardId).toBe("string");

    await sendText(page, "thanks");
    await expect(dialog.getByText("You are welcome.")).toBeVisible();
    const history = requests[1]?.history as Array<{
      role: string;
      content: string;
    }>;
    expect(history).toContainEqual({ role: "user", content: "Add buy milk" });
    const assistantTurn = history.find((turn) => turn.role === "assistant");
    expect(assistantTurn?.content).toContain("Adding that task now.");
    expect(assistantTurn?.content).toContain("```action");

    await dialog.getByRole("button", { name: "New chat" }).click();
    await expect(dialog.getByRole("button", { name: "Add a task" })).toBeVisible();
    await expect(dialog.getByText("You are welcome.")).toHaveCount(0);
  });

  test("asks for a board and applies the action from a board chip", async ({
    page,
  }) => {
    let active = await listActiveBoards();
    if (active.length < 2) {
      const id = await createTestBoard(`E2E Chat ${Date.now()}`);
      if (id) createdBoards.push(id);
      active = await listActiveBoards();
    }
    expect(active.length).toBeGreaterThan(0);

    const pendingAction = {
      type: "create_task",
      boardId: null,
      title: "Call plumber",
    };
    let currentBoardId: string | null = null;
    let resolveBody: Record<string, unknown> | null = null;

    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.kind === "resolve") {
        resolveBody = body;
        const board = active.find((entry) => entry.id === body.boardId);
        if (!board) {
          await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_request" }) });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            result: {
              action: { ...pendingAction, boardId: board.id },
              status: "applied",
              message: `Added “Call plumber” to ${board.emoji} ${board.name} · Backlog`,
              taskId: TASK_ID,
              boardId: board.id,
              boardName: board.name,
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "Which board should I use?" },
          {
            type: "action",
            result: {
              action: pendingAction,
              status: "needs_board",
              message: "Which board should “Call plumber” go on?",
            },
          },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    await page.goto("/board");
    await page.waitForURL(/\/board\?board=/);
    currentBoardId = new URL(page.url()).searchParams.get("board");
    await askButton(page).click();
    const dialog = chatDialog(page);
    await expect(dialog).toBeVisible();

    await sendText(page, "Add call plumber");
    const card = dialog.getByTestId("chat-action-card");
    await expect(card).toHaveAttribute("data-status", "needs_board");
    await expect(card).toContainText("Which board should “Call plumber” go on?");

    for (const board of active) {
      await expect(
        card.getByRole("button", { name: board.name, exact: true }),
      ).toBeVisible();
    }

    const target =
      active.find((board) => board.id !== currentBoardId) ?? active[0]!;
    await card
      .getByRole("button", { name: target.name, exact: true })
      .click();

    await expect(card).toHaveAttribute("data-status", "applied");
    await expect(card).toContainText(`Added “Call plumber” to ${target.emoji} ${target.name}`);
    expect(resolveBody).toMatchObject({
      kind: "resolve",
      boardId: target.id,
      action: pendingAction,
    });

    if (target.id !== currentBoardId) {
      const view = card.getByRole("button", { name: `View ${target.name}` });
      await expect(view).toBeVisible();
      await view.click();
      await expect(page).toHaveURL(new RegExp(`board=${target.id}`));
    }
  });

  test("needs a click to delete and cancel keeps the task", async ({ page }) => {
    const deleteAction = { type: "delete_task", taskId: TASK_ID_2 };
    let resolveCalls = 0;
    let resolveBody: Record<string, unknown> | null = null;

    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.kind === "resolve") {
        resolveCalls += 1;
        resolveBody = body;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            result: {
              action: deleteAction,
              status: "applied",
              message: "Deleted “Old note”",
              taskId: TASK_ID_2,
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "I can delete that for you." },
          {
            type: "action",
            result: {
              action: deleteAction,
              status: "needs_confirm",
              message: "Delete “Old note”?",
              taskId: TASK_ID_2,
            },
          },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    await openChat(page);
    const dialog = chatDialog(page);
    await sendText(page, "Delete old note");
    let card = dialog.getByTestId("chat-action-card");
    await expect(card).toHaveAttribute("data-status", "needs_confirm");
    await expect(card).toContainText("Delete “Old note”?");

    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(card).toHaveAttribute("data-status", "cancelled");
    await expect(card).toContainText("Cancelled. The task was not deleted.");
    expect(resolveCalls).toBe(0);

    await sendText(page, "Delete old note please");
    await expect(dialog.getByTestId("chat-action-card")).toHaveCount(2);
    card = dialog
      .getByTestId("chat-action-card")
      .filter({ hasText: "Old note" });
    await expect(card).toHaveAttribute("data-status", "needs_confirm");
    await card.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(card).toHaveAttribute("data-status", "applied");
    await expect(card).toContainText("Deleted “Old note”");
    expect(resolveCalls).toBe(1);
    expect(resolveBody).toMatchObject({
      kind: "resolve",
      action: deleteAction,
      boardId: null,
    });
  });

  test("shows rate limit and stream errors in plain words", async ({ page }) => {
    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (body.text === "limit") {
        await route.fulfill({
          status: 429,
          contentType: "text/event-stream",
          body: sse([{ type: "error", code: "rate_limited" }, { type: "done" }]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "Part of the reply" },
          { type: "error", code: "disconnected" },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    await openChat(page);
    const dialog = chatDialog(page);
    await sendText(page, "limit");
    await expect(dialog.getByRole("alert")).toHaveText("Hourly AI limit reached.");
    await expect(dialog.getByTestId("chat-action-card")).toHaveCount(0);

    await sendText(page, "partial");
    await expect(dialog.getByText("Part of the reply")).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveText("The reply stopped.");
  });

  test("does not overlap Quick Add, fits the viewport and passes axe", async ({
    page,
  }) => {
    await page.goto("/board");
    await page.waitForURL(/\/board\?board=/);

    const ask = askButton(page);
    const quickAdd = page.getByRole("button", { name: "Quick Add" });
    await expect(ask).toBeVisible();
    await expect(quickAdd).toBeVisible();

    const askBox = await ask.boundingBox();
    const quickAddBox = await quickAdd.boundingBox();
    expect(askBox).not.toBeNull();
    expect(quickAddBox).not.toBeNull();
    if (askBox && quickAddBox) {
      const above = askBox.y + askBox.height <= quickAddBox.y + 1;
      const beside = askBox.x + askBox.width <= quickAddBox.x + 1;
      expect(above || beside).toBe(true);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await quickAdd.click();
    const quickAddDialog = page.getByRole("dialog", { name: "Quick Add" });
    await expect(quickAddDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(quickAddDialog).toHaveCount(0);

    await ask.click();
    const dialog = chatDialog(page);
    await expect(dialog).toBeVisible();

    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    if (box && viewport) {
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    }

    const results = await new AxeBuilder({ page })
      .include('[role="dialog"][aria-label="Board assistant"]')
      .analyze();
    expect(
      results.violations.filter(
        (violation) =>
          violation.impact === "critical" || violation.impact === "serious",
      ),
    ).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});
