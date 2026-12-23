import { expect, test, type Page } from "@playwright/test";

import { OWNER_EMAIL, OWNER_PASSWORD } from "./helpers/auth";
import { deleteGoalsByTitles } from "./helpers/test-data";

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

async function openGoalsChat(page: Page) {
  await page.goto("/goals");
  await expect(askButton(page)).toBeVisible({ timeout: 20_000 });
  await askButton(page).click();
  await expect(chatDialog(page)).toBeVisible();
}

async function sendText(page: Page, text: string) {
  await chatInput(page).fill(text);
  await chatInput(page).press("Enter");
}

/** Sign in with a slow-network allowance: the cloud auth call can pass 8 seconds. */
async function loginOwner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(OWNER_EMAIL);
  await page.getByLabel("Password").fill(OWNER_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/today/, { timeout: 40_000 });
}

test.describe("Phase 9 goals assistant", () => {
  test.describe.configure({ timeout: 90_000 });
  test.skip(skip, "Supabase owner required");

  test.beforeEach(async ({ page }) => {
    await loginOwner(page);
  });

  test("opens from the Goals tab and applies a goal with sub-goals", async ({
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
            { type: "delta", text: "Creating " },
            { type: "delta", text: "that goal now." },
            {
              type: "action",
              result: {
                action: {
                  type: "create_goal",
                  title: "Learn Rust",
                  goalType: "project",
                  items: ["Read the book", "Build a CLI"],
                },
                status: "applied",
                message: "Created goal “Learn Rust” with 2 sub-goals",
                goalId: GOAL_ID,
              },
            },
            {
              type: "done",
              model: "fake-free",
              actionBlock:
                '```action\n[{"type":"create_goal","title":"Learn Rust","items":["Read the book","Build a CLI"]}]\n```',
            },
          ]),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([
            { type: "delta", text: "Ask me any time." },
            { type: "done", model: "fake-free" },
          ]),
        });
      }
    });

    await openGoalsChat(page);
    const dialog = chatDialog(page);
    for (const name of [
      "New goal",
      "Plan sub-goals",
      "Add sub-goals",
      "Update a goal",
      "Delete a goal",
    ]) {
      await expect(dialog.getByRole("button", { name })).toBeVisible();
    }

    await dialog.getByRole("button", { name: "New goal" }).click();
    await expect(chatInput(page)).toHaveValue("Create a goal to ");

    await sendText(page, "Create a goal to learn Rust with sub-goals");
    await expect(
      dialog.getByText("Create a goal to learn Rust with sub-goals", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(dialog.getByText("Creating that goal now.")).toBeVisible();
    const card = dialog.getByTestId("chat-action-card");
    await expect(card).toHaveAttribute("data-status", "applied");
    await expect(card).toContainText(
      "Created goal “Learn Rust” with 2 sub-goals",
    );
    await expect(card.getByRole("link", { name: "View goal" })).toHaveAttribute(
      "href",
      `/goals/${GOAL_ID}`,
    );

    expect(requests[0]).toMatchObject({
      kind: "message",
      scope: "goals",
      text: "Create a goal to learn Rust with sub-goals",
      history: [],
    });

    await sendText(page, "thanks");
    await expect(dialog.getByText("Ask me any time.")).toBeVisible();
    const history = requests[1]?.history as Array<{
      role: string;
      content: string;
    }>;
    const assistantTurn = history.find((turn) => turn.role === "assistant");
    expect(assistantTurn?.content).toContain("Creating that goal now.");
    expect(assistantTurn?.content).toContain("```action");

    await dialog.getByRole("button", { name: "New chat" }).click();
    await expect(dialog.getByRole("button", { name: "New goal" })).toBeVisible();
    await expect(dialog.getByText("Ask me any time.")).toHaveCount(0);
  });

  test("updates a sub-goal and needs a click to delete a goal", async ({
    page,
  }) => {
    const deleteAction = { type: "delete_goal", goalId: GOAL_ID };
    let resolveCalls = 0;
    let resolveBody: Record<string, unknown> | null = null;
    let messageCall = 0;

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
              message: "Deleted goal “Learn Rust”",
              goalId: GOAL_ID,
            },
          }),
        });
        return;
      }
      messageCall += 1;
      if (messageCall === 1) {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([
            { type: "delta", text: "Marked that sub-goal done." },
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
              },
            },
            { type: "done", model: "fake-free" },
          ]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "I can delete that goal." },
          {
            type: "action",
            result: {
              action: deleteAction,
              status: "needs_confirm",
              message: "Delete goal “Learn Rust” and its sub-goals?",
              goalId: GOAL_ID,
            },
          },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    await openGoalsChat(page);
    const dialog = chatDialog(page);

    await sendText(page, "Mark read the book done");
    let card = dialog.getByTestId("chat-action-card");
    await expect(card).toHaveAttribute("data-status", "applied");
    await expect(card).toContainText("Marked “Read the book” as Done");
    await expect(card.getByRole("link", { name: "View goal" })).toBeVisible();

    await sendText(page, "Delete my goal Learn Rust");
    await expect(dialog.getByTestId("chat-action-card")).toHaveCount(2);
    card = dialog.getByTestId("chat-action-card").last();
    await expect(card).toHaveAttribute("data-status", "needs_confirm");
    await expect(card).toContainText(
      "Delete goal “Learn Rust” and its sub-goals?",
    );

    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(card).toHaveAttribute("data-status", "cancelled");
    await expect(card).toContainText("Cancelled. The goal was not deleted.");
    expect(resolveCalls).toBe(0);

    await sendText(page, "Delete my goal Learn Rust please");
    await expect(dialog.getByTestId("chat-action-card")).toHaveCount(3);
    card = dialog.getByTestId("chat-action-card").last();
    await expect(card).toHaveAttribute("data-status", "needs_confirm");
    await card.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(card).toHaveAttribute("data-status", "applied");
    await expect(card).toContainText("Deleted goal “Learn Rust”");
    await expect(card.getByRole("link", { name: "View goal" })).toHaveCount(0);
    expect(resolveCalls).toBe(1);
    expect(resolveBody).toMatchObject({
      kind: "resolve",
      action: deleteAction,
      boardId: null,
    });
  });

  test("sends the open goal as currentGoalId from the goal page", async ({
    page,
  }) => {
    const title = `E2E Goals Chat ${Date.now()}`;
    const requests: Array<Record<string, unknown>> = [];
    await page.route("**/api/board-chat", async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      requests.push(body);
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse([
          { type: "delta", text: "I see this goal." },
          { type: "done", model: "fake-free" },
        ]),
      });
    });

    try {
      await page.goto("/goals");
      await page.getByRole("button", { name: "New goal" }).click();
      const form = page.getByRole("dialog", { name: "New goal" });
      await form.getByLabel("Name").fill(title);
      await form.getByRole("button", { name: "Create goal" }).click();
      await expect(form).toBeHidden();
      await page.getByRole("link", { name: title }).first().click();
      await expect(page.getByRole("heading", { name: title })).toBeVisible({
        timeout: 20_000,
      });
      const goalId = new URL(page.url()).pathname.split("/").pop();

      await expect(askButton(page)).toBeVisible();
      await askButton(page).click();
      const dialog = chatDialog(page);
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(`Looking at ${title}`)).toBeVisible();

      for (const name of [
        "Add sub-goals",
        "Break it down",
        "Mark next done",
        "Edit this goal",
        "Delete this goal",
      ]) {
        await expect(dialog.getByRole("button", { name })).toBeVisible();
      }
      await dialog.getByRole("button", { name: "Add sub-goals" }).click();
      await expect(chatInput(page)).toHaveValue("Add sub-goals to this goal: ");

      await sendText(page, "Add sub-goals to this goal");
      await expect(dialog.getByText("I see this goal.")).toBeVisible();
      expect(requests[0]).toMatchObject({
        kind: "message",
        scope: "goals",
        currentGoalId: goalId,
        text: "Add sub-goals to this goal",
      });
    } finally {
      await deleteGoalsByTitles([title]);
    }
  });
});
