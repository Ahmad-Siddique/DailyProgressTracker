import { describe, expect, it } from "vitest";
import {
  MAX_ACTIONS_PER_REPLY,
  MAX_TASK_TITLE,
  normalizeChatTime,
  parseActionList,
  parseBoardChatAction,
  parseReply,
  parseResolveBody,
  visibleWhileStreaming,
} from "../../src/features/board-chat/actions";
import { GOAL_CHAT_ACTION_TYPES } from "../../src/features/board-chat/types";

const TASK_ID = "11111111-1111-4111-8111-111111111111";
const BOARD_ID = "22222222-2222-4222-8222-222222222222";

describe("board chat action parser", () => {
  it("shows plain text with no action block unchanged", () => {
    const parsed = parseReply("Here are three ideas for the launch.");
    expect(parsed.visibleText).toBe("Here are three ideas for the launch.");
    expect(parsed.actionEntries).toEqual([]);
    expect(parsed.invalidActionBlock).toBe(false);
  });

  it("hides an action block and keeps the text before it", () => {
    const parsed = parseReply(
      `Adding it now.\n\n\`\`\`action\n[{"type":"create_task","title":"Buy milk","boardId":null}]\n\`\`\``,
    );
    expect(parsed.visibleText).toBe("Adding it now.");
    expect(parsed.actionEntries).toHaveLength(1);
    expect(parsed.invalidActionBlock).toBe(false);
  });

  it("keeps text that comes after the action block", () => {
    const parsed = parseReply(
      `Before.\n\`\`\`action\n[{"type":"delete_task","taskId":"${TASK_ID}"}]\n\`\`\`\nAfter.`,
    );
    expect(parsed.visibleText).toBe("Before.\n\nAfter.");
    expect(parsed.actionEntries).toHaveLength(1);
  });

  it("treats an unclosed action fence as a block to the end of the reply", () => {
    const parsed = parseReply(
      `Adding it.\n\`\`\`action\n[{"type":"create_task","title":"Buy milk"}`,
    );
    expect(parsed.visibleText).toBe("Adding it.");
    expect(parsed.actionEntries).toEqual([]);
    expect(parsed.invalidActionBlock).toBe(true);
  });

  it("flags an action block with broken JSON", () => {
    const parsed = parseReply("Hmm.\n```action\n[{\"type\":\n```");
    expect(parsed.visibleText).toBe("Hmm.");
    expect(parsed.actionEntries).toEqual([]);
    expect(parsed.invalidActionBlock).toBe(true);
  });

  it("keeps an unrelated json fence in the visible text", () => {
    const parsed = parseReply(
      "Ideas:\n```json\n{\"ideas\":[\"a\",\"b\"]}\n```",
    );
    expect(parsed.visibleText).toContain("{\"ideas\"");
    expect(parsed.actionEntries).toEqual([]);
  });

  it("accepts an untagged json array of known actions", () => {
    const parsed = parseReply(
      `Sure.\n\`\`\`json\n[{"type":"move_task","taskId":"${TASK_ID}","status":"done"}]\n\`\`\``,
    );
    expect(parsed.visibleText).toBe("Sure.");
    expect(parsed.actionEntries).toHaveLength(1);
  });

  it("accepts a tool_call block used by some free models", () => {
    const parsed = parseReply(
      `I'll add it now.<tool_call>action\n[{"type":"create_task","title":"Buy gloves","month":"2026-12"}]`,
    );
    expect(parsed.visibleText).toBe("I'll add it now.");
    expect(parsed.actionEntries).toEqual([
      { type: "create_task", title: "Buy gloves", month: "2026-12" },
    ]);
    expect(parsed.invalidActionBlock).toBe(false);
  });

  it("accepts a closed tool_call block and hides it from the stream", () => {
    const parsed = parseReply(
      `Sure.<tool_call>{"type":"delete_task","taskId":"${TASK_ID}"}</tool_call>Done.`,
    );
    expect(parsed.visibleText).toBe("Sure.Done.");
    expect(parsed.actionEntries).toHaveLength(1);
    expect(visibleWhileStreaming("Adding it.<tool_call>action\n[")).toBe(
      "Adding it.",
    );
    expect(visibleWhileStreaming("Adding it.<tool")).toBe("Adding it.");
  });

  it("keeps backticks that may start a fence out of the streamed text", () => {
    expect(visibleWhileStreaming("Adding it.")).toBe("Adding it.");
    expect(visibleWhileStreaming("Adding it. `")).toBe("Adding it. ");
    expect(visibleWhileStreaming("Adding it. ``")).toBe("Adding it. ");
    expect(
      visibleWhileStreaming('Adding it.\n```action\n[{"type":"create_task"}]'),
    ).toBe("Adding it.\n");
  });
});

describe("board chat action validation", () => {
  it("normalizes times and rejects out-of-range hours", () => {
    expect(normalizeChatTime("9:30")).toBe("09:30:00");
    expect(normalizeChatTime("09:30")).toBe("09:30:00");
    expect(normalizeChatTime("23:59:59")).toBe("23:59:59");
    expect(normalizeChatTime("24:00")).toBeNull();
    expect(normalizeChatTime("nine")).toBeNull();
  });

  it("accepts a valid create_task and ignores unknown fields", () => {
    const parsed = parseBoardChatAction({
      type: "create_task",
      title: "  Buy   milk ",
      boardId: BOARD_ID,
      status: "todo",
      localDate: "2026-12-16",
      startTime: "9:05",
      endTime: "10:00",
      mandatory: true,
      owner_id: "attacker",
      position: "zzz",
      version: 99,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.action).toEqual({
      type: "create_task",
      boardId: BOARD_ID,
      title: "Buy milk",
      status: "todo",
      localDate: "2026-12-16",
      startTime: "09:05:00",
      endTime: "10:00:00",
      mandatory: true,
    });
    expect(JSON.stringify(parsed.action)).not.toContain("attacker");
  });

  it("accepts a month on creates and updates and rejects a bad month", () => {
    const created = parseBoardChatAction({
      type: "create_task",
      title: "Save money",
      boardId: BOARD_ID,
      month: "2026-12",
    });
    expect(created.ok).toBe(true);
    if (created.ok && created.action.type === "create_task") {
      expect(created.action.month).toBe("2026-12");
    }
    const cleared = parseBoardChatAction({
      type: "create_task",
      title: "Save money",
      month: null,
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok && cleared.action.type === "create_task") {
      expect(cleared.action.month).toBeNull();
    }
    const updated = parseBoardChatAction({
      type: "update_task",
      taskId: TASK_ID,
      month: "2027-01",
    });
    expect(updated.ok).toBe(true);
    if (updated.ok && updated.action.type === "update_task") {
      expect(updated.action.month).toBe("2027-01");
    }
    expect(
      parseBoardChatAction({ type: "create_task", title: "Ok", month: "2026-13" })
        .ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "create_task", title: "Ok", month: "Dec" }).ok,
    ).toBe(false);
  });

  it("rejects malformed creates", () => {
    const bad: unknown[] = [
      { type: "create_task" },
      { type: "create_task", title: "   " },
      { type: "create_task", title: "x".repeat(MAX_TASK_TITLE + 1) },
      { type: "create_task", title: "Ok", boardId: "not-a-uuid" },
      { type: "create_task", title: "Ok", status: "archived" },
      { type: "create_task", title: "Ok", localDate: "2026-02-30" },
      { type: "create_task", title: "Ok", startTime: "25:00" },
      { type: "create_task", title: "Ok", mandatory: "yes" },
      { type: "create_task", title: "Ok", notes: "n".repeat(2001) },
      { type: "unknown_action", taskId: TASK_ID },
      null,
      "create_task",
    ];
    for (const entry of bad) {
      expect(parseBoardChatAction(entry).ok, JSON.stringify(entry)).toBe(false);
    }
  });

  it("requires at least one change on update_task and move_task", () => {
    expect(
      parseBoardChatAction({ type: "update_task", taskId: TASK_ID }).ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "move_task", taskId: TASK_ID }).ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "update_task", taskId: "nope", title: "x" })
        .ok,
    ).toBe(false);
    const moved = parseBoardChatAction({
      type: "move_task",
      taskId: TASK_ID,
      status: "in_progress",
    });
    expect(moved.ok).toBe(true);
    if (moved.ok && moved.action.type === "move_task") {
      expect(moved.action.status).toBe("in_progress");
      expect(moved.action.boardId).toBeUndefined();
    }
  });

  it("checks delete_task ids", () => {
    expect(
      parseBoardChatAction({ type: "delete_task", taskId: TASK_ID }).ok,
    ).toBe(true);
    expect(parseBoardChatAction({ type: "delete_task", taskId: "x" }).ok).toBe(
      false,
    );
  });

  it("caps a reply at 20 actions and counts the rest as rejected", () => {
    const entries = Array.from({ length: MAX_ACTIONS_PER_REPLY + 3 }, (_, i) => ({
      type: "create_task",
      title: `Task ${i}`,
      boardId: null,
    }));
    const { actions, rejected } = parseActionList(entries);
    expect(actions).toHaveLength(MAX_ACTIONS_PER_REPLY);
    expect(rejected).toBe(3);
  });

  it("counts invalid entries as rejected", () => {
    const { actions, rejected } = parseActionList([
      { type: "create_task", title: "Good" },
      { type: "create_task", title: "" },
      { type: "move_task", taskId: TASK_ID, status: "done" },
    ]);
    expect(actions).toHaveLength(2);
    expect(rejected).toBe(1);
  });

  it("parses resolve bodies with an optional board id", () => {
    const action = { type: "create_task", title: "Walk", boardId: null };
    const withBoard = parseResolveBody({ kind: "resolve", action, boardId: BOARD_ID });
    expect(withBoard.ok).toBe(true);
    if (withBoard.ok) expect(withBoard.boardId).toBe(BOARD_ID);
    const withoutBoard = parseResolveBody({ kind: "resolve", action });
    expect(withoutBoard.ok).toBe(true);
    if (withoutBoard.ok) expect(withoutBoard.boardId).toBeNull();
    expect(
      parseResolveBody({ kind: "resolve", action, boardId: "bad" }).ok,
    ).toBe(false);
    expect(
      parseResolveBody({ kind: "resolve", action: { type: "nope" } }).ok,
    ).toBe(false);
  });
});

describe("board and goal action parsing", () => {
  const GOAL_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const ITEM_ID = "55555555-5555-4555-8555-555555555555";

  it("parses create_board with nested tasks and ignores boardId there", () => {
    const parsed = parseBoardChatAction({
      type: "create_board",
      name: "  Travel   plans ",
      kind: "monthly",
      emoji: "✈️",
      color: "teal",
      tasks: [
        {
          type: "create_task",
          title: "Book flight",
          status: "todo",
          boardId: BOARD_ID,
          owner_id: "attacker",
        },
        { title: "Pack bags", localDate: "2026-12-24" },
      ],
      owner_id: "attacker",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.action.type !== "create_board") return;
    expect(parsed.action.name).toBe("Travel plans");
    expect(parsed.action.kind).toBe("monthly");
    expect(parsed.action.emoji).toBe("✈️");
    expect(parsed.action.color).toBe("teal");
    expect(parsed.action.tasks).toEqual([
      { title: "Book flight", status: "todo" },
      { title: "Pack bags", localDate: "2026-12-24" },
    ]);
    expect(JSON.stringify(parsed.action)).not.toContain(BOARD_ID);
    expect(JSON.stringify(parsed.action)).not.toContain("attacker");
  });

  it("defaults a board to daily and checks board fields", () => {
    const daily = parseBoardChatAction({ type: "create_board", name: "Home" });
    expect(daily.ok).toBe(true);
    if (daily.ok && daily.action.type === "create_board") {
      expect(daily.action.kind).toBe("daily");
    }
    const bad: unknown[] = [
      { type: "create_board" },
      { type: "create_board", name: "" },
      { type: "create_board", name: "x".repeat(41) },
      { type: "create_board", name: "Ok", kind: "weekly" },
      { type: "create_board", name: "Ok", emoji: "" },
      { type: "create_board", name: "Ok", emoji: "123456789" },
      { type: "create_board", name: "Ok", color: "pink" },
      { type: "create_board", name: "Ok", days: [0] },
      { type: "create_board", name: "Ok", days: [1, 8] },
      { type: "create_board", name: "Ok", followsDay: "yes" },
      { type: "create_board", name: "Ok", tasks: [{ title: "" }] },
      {
        type: "create_board",
        name: "Ok",
        tasks: Array.from({ length: 21 }, (_, i) => ({ title: `T${i}` })),
      },
      { type: "update_board", boardId: BOARD_ID },
      { type: "update_board", boardId: "b1", name: "x".repeat(41) },
      { type: "update_board", boardId: "nope", name: "New" },
    ];
    for (const entry of bad) {
      expect(parseBoardChatAction(entry).ok, JSON.stringify(entry)).toBe(false);
    }
    const updated = parseBoardChatAction({
      type: "update_board",
      boardId: "b1",
      name: " Home ",
      days: [6, 7, 6],
      followsDay: true,
    });
    expect(updated.ok).toBe(true);
    if (updated.ok && updated.action.type === "update_board") {
      expect(updated.action.name).toBe("Home");
      expect(updated.action.days).toEqual([6, 7]);
      expect(updated.action.followsDay).toBe(true);
    }
  });

  it("parses create_goal for every goal type and converts money amounts", () => {
    const project = parseBoardChatAction({
      type: "create_goal",
      title: " Learn   Rust ",
      goalType: "project",
      deadlineDate: "2027-03-31",
      priority: "high",
      items: ["Read the book", " Build a CLI "],
      owner_id: "attacker",
    });
    expect(project.ok).toBe(true);
    if (project.ok && project.action.type === "create_goal") {
      expect(project.action).toMatchObject({
        type: "create_goal",
        title: "Learn Rust",
        goalType: "project",
        deadlineDate: "2027-03-31",
        priority: "high",
        items: ["Read the book", "Build a CLI"],
      });
      expect(JSON.stringify(project.action)).not.toContain("attacker");
    }

    const money = parseBoardChatAction({
      type: "create_goal",
      title: "New bike",
      goalType: "money",
      currency: "PKR",
      targetAmount: 120000,
      openingAmount: "500.5",
    });
    expect(money.ok).toBe(true);
    if (money.ok && money.action.type === "create_goal") {
      expect(money.action.currency).toBe("PKR");
      expect(money.action.targetMinor).toBe("12000000");
      expect(money.action.openingMinor).toBe("50050");
    }

    const habit = parseBoardChatAction({
      type: "create_goal",
      title: "Read daily",
      goalType: "habit",
      cadence: "daily",
    });
    expect(habit.ok).toBe(true);

    const custom = parseBoardChatAction({
      type: "create_goal",
      title: "Side project",
      goalType: "custom",
      categoryLabel: "Business",
    });
    expect(custom.ok).toBe(true);
    if (custom.ok && custom.action.type === "create_goal") {
      expect(custom.action.categoryLabel).toBe("Business");
    }

    const bad: unknown[] = [
      { type: "create_goal" },
      { type: "create_goal", title: "Ok", goalType: "dream" },
      { type: "create_goal", title: "Ok", goalType: "money", targetAmount: 0, currency: "PKR" },
      { type: "create_goal", title: "Ok", goalType: "money", targetAmount: -5, currency: "PKR" },
      { type: "create_goal", title: "Ok", goalType: "money", targetAmount: "abc", currency: "PKR" },
      { type: "create_goal", title: "Ok", currency: "EUR" },
      { type: "create_goal", title: "Ok", cadence: "hourly" },
      { type: "create_goal", title: "Ok", priority: "urgent" },
      { type: "create_goal", title: "Ok", deadlineDate: "2027-02-30" },
      { type: "create_goal", title: "Ok", targetValue: -1 },
    ];
    for (const entry of bad) {
      expect(parseBoardChatAction(entry).ok, JSON.stringify(entry)).toBe(false);
    }

    const blankItems = parseBoardChatAction({
      type: "create_goal",
      title: "Ok",
      items: [""],
    });
    expect(blankItems.ok).toBe(true);
    if (blankItems.ok && blankItems.action.type === "create_goal") {
      expect(blankItems.action.items).toBeUndefined();
    }
  });

  it("parses goal updates, milestones and goal deletes", () => {
    const updated = parseBoardChatAction({
      type: "update_goal",
      goalId: "g2",
      title: "Ship it",
      deadlineDate: null,
      priority: "low",
    });
    expect(updated.ok).toBe(true);
    if (updated.ok && updated.action.type === "update_goal") {
      expect(updated.action).toMatchObject({
        goalId: "g2",
        title: "Ship it",
        deadlineDate: null,
        priority: "low",
      });
    }
    expect(parseBoardChatAction({ type: "update_goal", goalId: GOAL_ID }).ok).toBe(false);
    expect(parseBoardChatAction({ type: "update_goal", goalId: "nope", title: "x" }).ok).toBe(false);

    const added = parseBoardChatAction({ type: "add_goal_item", goalId: "g1", title: " Deploy " });
    expect(added.ok).toBe(true);
    if (added.ok && added.action.type === "add_goal_item") {
      expect(added.action).toEqual({ type: "add_goal_item", goalId: "g1", title: "Deploy" });
    }
    expect(parseBoardChatAction({ type: "add_goal_item", goalId: "g1", title: "" }).ok).toBe(false);

    const item = parseBoardChatAction({ type: "update_goal_item", itemId: "i1_2", status: "done" });
    expect(item.ok).toBe(true);
    if (item.ok && item.action.type === "update_goal_item") {
      expect(item.action).toEqual({ type: "update_goal_item", itemId: "i1_2", status: "done" });
    }
    expect(parseBoardChatAction({ type: "update_goal_item", itemId: ITEM_ID }).ok).toBe(false);
    expect(parseBoardChatAction({ type: "update_goal_item", itemId: ITEM_ID, status: "finished" }).ok).toBe(false);

    expect(parseBoardChatAction({ type: "delete_goal", goalId: GOAL_ID }).ok).toBe(true);
    expect(parseBoardChatAction({ type: "delete_goal_item", itemId: "i1_1" }).ok).toBe(true);
    expect(parseBoardChatAction({ type: "delete_goal", goalId: "x" }).ok).toBe(false);
    expect(parseBoardChatAction({ type: "delete_goal_item", itemId: "x" }).ok).toBe(false);
  });

  it("parses full goal updates, custom fields and several sub-goals", () => {
    const updated = parseBoardChatAction({
      type: "update_goal",
      goalId: "g1",
      title: "New laptop",
      notes: null,
      deadlineDate: "2027-06-30",
      startDate: "2027-01-01",
      currency: "USD",
      targetAmount: "1,500.5",
      openingAmount: 200,
      cadence: "weekly",
      targetValue: "12",
      unit: "books",
      archived: true,
      customFields: [{ label: " Store ", value: " Amazon " }],
      owner_id: "attacker",
    });
    expect(updated.ok).toBe(true);
    if (updated.ok && updated.action.type === "update_goal") {
      expect(updated.action).toMatchObject({
        goalId: "g1",
        title: "New laptop",
        notes: null,
        deadlineDate: "2027-06-30",
        startDate: "2027-01-01",
        currency: "USD",
        targetMinor: "150050",
        openingMinor: "20000",
        cadence: "weekly",
        targetValue: 12,
        unit: "books",
        archived: true,
        customFields: [{ label: "Store", value: "Amazon" }],
      });
      expect(JSON.stringify(updated.action)).not.toContain("attacker");
    }

    const cleared = parseBoardChatAction({
      type: "update_goal",
      goalId: GOAL_ID,
      startDate: null,
      targetValue: null,
      unit: "",
      customFields: [],
      archived: false,
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok && cleared.action.type === "update_goal") {
      expect(cleared.action).toMatchObject({
        startDate: null,
        targetValue: null,
        unit: null,
        customFields: [],
        archived: false,
      });
    }

    const badUpdates: unknown[] = [
      { type: "update_goal", goalId: "g1", archived: "yes" },
      { type: "update_goal", goalId: "g1", currency: "EUR" },
      { type: "update_goal", goalId: "g1", targetAmount: 0 },
      { type: "update_goal", goalId: "g1", openingAmount: -5 },
      { type: "update_goal", goalId: "g1", cadence: "hourly" },
      { type: "update_goal", goalId: "g1", targetValue: -1 },
      { type: "update_goal", goalId: "g1", startDate: "2027-02-30" },
      { type: "update_goal", goalId: "g1", customFields: "Store" },
      { type: "update_goal", goalId: "g1", customFields: [{ label: "", value: "x" }] },
      {
        type: "update_goal",
        goalId: "g1",
        customFields: Array.from({ length: 21 }, (_, i) => ({
          label: `Field ${i}`,
          value: "x",
        })),
      },
    ];
    for (const entry of badUpdates) {
      expect(parseBoardChatAction(entry).ok, JSON.stringify(entry)).toBe(false);
    }

    const created = parseBoardChatAction({
      type: "create_goal",
      title: "Business",
      goalType: "custom",
      categoryLabel: "Work",
      customFields: [{ label: "Client", value: "Acme" }],
    });
    expect(created.ok).toBe(true);
    if (created.ok && created.action.type === "create_goal") {
      expect(created.action.customFields).toEqual([
        { label: "Client", value: "Acme" },
      ]);
    }

    const many = parseBoardChatAction({
      type: "add_goal_items",
      goalId: "g1",
      items: [" Write tests ", "Deploy the app"],
    });
    expect(many.ok).toBe(true);
    if (many.ok && many.action.type === "add_goal_items") {
      expect(many.action).toEqual({
        type: "add_goal_items",
        goalId: "g1",
        items: ["Write tests", "Deploy the app"],
      });
    }
    const badItems: unknown[] = [
      { type: "add_goal_items", goalId: "g1", items: [] },
      { type: "add_goal_items", goalId: "g1", items: [""] },
      { type: "add_goal_items", goalId: "g1" },
      { type: "add_goal_items", goalId: "bad", items: ["Deploy"] },
    ];
    for (const entry of badItems) {
      expect(parseBoardChatAction(entry).ok, JSON.stringify(entry)).toBe(false);
    }

    const loose = parseBoardChatAction({
      type: "add_goal_items",
      goalId: "g1",
      subgoals: [
        { title: "Write tests" },
        { name: "Deploy the app" },
        "Ship it",
        { title: "" },
      ],
    });
    expect(loose.ok).toBe(true);
    if (loose.ok && loose.action.type === "add_goal_items") {
      expect(loose.action.items).toEqual([
        "Write tests",
        "Deploy the app",
        "Ship it",
      ]);
    }
    const single = parseBoardChatAction({
      type: "add_goal_items",
      goalId: "g1",
      items: "Deploy",
    });
    expect(single.ok).toBe(true);
    const capped = parseBoardChatAction({
      type: "add_goal_items",
      goalId: "g1",
      items: Array.from({ length: 35 }, (_, i) => `Step ${i}`),
    });
    expect(capped.ok).toBe(true);
    if (capped.ok && capped.action.type === "add_goal_items") {
      expect(capped.action.items).toHaveLength(30);
    }
    const createdLoose = parseBoardChatAction({
      type: "create_goal",
      title: "Monthly essentials",
      goalType: "habit",
      steps: [{ title: "January power bank" }, "February watch"],
    });
    expect(createdLoose.ok).toBe(true);
    if (createdLoose.ok && createdLoose.action.type === "create_goal") {
      expect(createdLoose.action.items).toEqual([
        "January power bank",
        "February watch",
      ]);
    }
    const brokenItems = parseBoardChatAction({
      type: "create_goal",
      title: "Still created",
      items: [{ title: "" }, 42],
    });
    expect(brokenItems.ok).toBe(true);
    if (brokenItems.ok && brokenItems.action.type === "create_goal") {
      expect(brokenItems.action.items).toBeUndefined();
    }
  });

  it("repairs a trailing comma or stray label around an action block", () => {
    const trailing = parseReply(
      'Deleting it.\n```action\n[{"type":"delete_goal","goalId":"g2"},]\n```',
    );
    expect(trailing.visibleText).toBe("Deleting it.");
    expect(trailing.invalidActionBlock).toBe(false);
    expect(trailing.actionEntries).toEqual([
      { type: "delete_goal", goalId: "g2" },
    ]);

    const labeled = parseReply(
      'Deleting it.\n```action\nHere is the action:\n[{"type":"delete_goal","goalId":"g2"}]\n```',
    );
    expect(labeled.visibleText).toBe("Deleting it.");
    expect(labeled.invalidActionBlock).toBe(false);
    expect(labeled.actionEntries).toHaveLength(1);

    expect(parseReply("```action\nnot json at all\n```").invalidActionBlock).toBe(
      true,
    );
  });

  it("accepts trimmed refs and common alternate goal key names", () => {
    const aliases = {
      boards: {},
      tasks: {},
      goals: { g1: GOAL_ID, g2: BOARD_ID },
      items: { i1_1: ITEM_ID },
    };
    const parsed = parseActionList(
      [
        { type: "delete_goal", id: " g2 " },
        { type: "update_goal", goal_id: "g1", title: "New title" },
        { type: "add_goal_items", goal: "g1", items: ["Write tests"] },
        { type: "update_goal_item", subGoalId: "i1_1", status: "done" },
        { type: "delete_goal_item", item_id: "i1_1", title: "Read" },
        // A named-but-invalid ref is rejected even when another key is valid.
        { type: "delete_goal", goalId: "bad", id: "g1" },
        { type: "delete_goal_item", itemId: "bad", id: "i1_1" },
      ],
      aliases,
      { allowedTypes: GOAL_CHAT_ACTION_TYPES },
    );
    expect(parsed.rejected).toBe(2);
    expect(parsed.actions).toMatchObject([
      { type: "delete_goal", goalId: BOARD_ID },
      { type: "update_goal", goalId: GOAL_ID, title: "New title" },
      { type: "add_goal_items", goalId: GOAL_ID },
      { type: "update_goal_item", itemId: ITEM_ID, status: "done" },
      { type: "delete_goal_item", itemId: ITEM_ID, title: "Read" },
    ]);
  });

  it("folds same-reply sub-goal actions into the single new goal", () => {
    const aliases = {
      boards: {},
      tasks: {},
      goals: { g1: GOAL_ID },
      items: {},
    };
    const parsed = parseActionList(
      [
        {
          type: "create_goal",
          title: "Monthly essentials",
          goalType: "habit",
        },
        {
          type: "add_goal_items",
          goalId: "new_goal",
          items: ["Buy power bank", "Buy watch"],
        },
        { type: "add_goal_item", goalId: "g2", title: "Buy watch" },
        { type: "add_goal_item", goalId: "g1", title: "Existing goal step" },
      ],
      aliases,
      { allowedTypes: GOAL_CHAT_ACTION_TYPES },
    );
    expect(parsed.rejected).toBe(0);
    expect(parsed.actions).toHaveLength(2);
    expect(parsed.actions[0]).toMatchObject({
      type: "create_goal",
      title: "Monthly essentials",
      items: ["Buy power bank", "Buy watch"],
    });
    expect(parsed.actions[1]).toMatchObject({
      type: "add_goal_item",
      goalId: GOAL_ID,
      title: "Existing goal step",
    });
  });

  it("limits the goals scope to goal actions and resolves goal refs", () => {
    const aliases = {
      boards: { b1: BOARD_ID },
      tasks: { t1: TASK_ID },
      goals: { g1: GOAL_ID },
      items: { i1_1: ITEM_ID },
    };
    const { actions, rejected } = parseActionList(
      [
        { type: "create_task", title: "Buy milk", boardId: "b1" },
        { type: "create_board", name: "Home" },
        { type: "create_goal", title: "Learn Rust", items: ["Read"] },
        { type: "add_goal_items", goalId: "g1", items: ["Write tests"] },
        { type: "update_goal_item", itemId: "i1_1", status: "done" },
        { type: "delete_goal", goalId: "g1" },
      ],
      aliases,
      { allowedTypes: GOAL_CHAT_ACTION_TYPES },
    );
    expect(rejected).toBe(2);
    expect(actions.map((action) => action.type)).toEqual([
      "create_goal",
      "add_goal_items",
      "update_goal_item",
      "delete_goal",
    ]);
    expect(actions[1]).toMatchObject({ goalId: GOAL_ID });
    expect(actions[2]).toMatchObject({ itemId: ITEM_ID });
    expect(actions[3]).toMatchObject({ goalId: GOAL_ID });
  });

  it("maps short ref ids to UUIDs and drops unknown aliases", () => {
    const aliases = {
      boards: { b1: BOARD_ID },
      tasks: { t1: TASK_ID },
      goals: { g1: GOAL_ID },
      items: { i1_1: ITEM_ID },
    };
    const { actions, rejected } = parseActionList(
      [
        { type: "create_task", title: "Buy milk", boardId: "b1" },
        { type: "move_task", taskId: "t1", status: "done" },
        { type: "update_goal", goalId: "g1", title: "New title" },
        { type: "update_goal_item", itemId: "i1_1", status: "done" },
        { type: "create_task", title: "Nope", boardId: "b9" },
        { type: "move_task", taskId: "t9", status: "done" },
      ],
      aliases,
    );
    expect(rejected).toBe(2);
    expect(actions.map((action) => action.type)).toEqual([
      "create_task",
      "move_task",
      "update_goal",
      "update_goal_item",
    ]);
    expect(actions[0]).toMatchObject({ boardId: BOARD_ID });
    expect(actions[1]).toMatchObject({ taskId: TASK_ID });
    expect(actions[2]).toMatchObject({ goalId: GOAL_ID });
    expect(actions[3]).toMatchObject({ itemId: ITEM_ID });
  });

  it("refuses aliases in a resolve body, which must carry real UUIDs", () => {
    expect(
      parseResolveBody({ kind: "resolve", action: { type: "create_task", title: "Walk", boardId: "b1" } }).ok,
    ).toBe(false);
    expect(
      parseResolveBody({ kind: "resolve", action: { type: "delete_goal", goalId: "g1" } }).ok,
    ).toBe(false);
    expect(
      parseResolveBody({ kind: "resolve", action: { type: "delete_goal", goalId: GOAL_ID } }).ok,
    ).toBe(true);
  });
});

describe("ask_choice action", () => {
  it("parses a choice question with cleaned, deduped options", () => {
    const parsed = parseBoardChatAction({
      type: "ask_choice",
      question: " How often should this habit run? ",
      options: ["Daily", " weekly ", "Daily", "", "Monthly"],
    });
    expect(parsed).toEqual({
      ok: true,
      action: {
        type: "ask_choice",
        question: "How often should this habit run?",
        options: ["Daily", "weekly", "Monthly"],
      },
    });
  });

  it("needs a question and at least two options", () => {
    expect(
      parseBoardChatAction({
        type: "ask_choice",
        question: "Pick one",
        options: ["Only"],
      }).ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "ask_choice", question: "", options: ["A", "B"] })
        .ok,
    ).toBe(false);
    expect(
      parseBoardChatAction({ type: "ask_choice", options: ["A", "B"] }).ok,
    ).toBe(false);
  });

  it("is allowed in goals chat and in resolve bodies", () => {
    expect(GOAL_CHAT_ACTION_TYPES).toContain("ask_choice");
    expect(
      parseResolveBody({
        kind: "resolve",
        action: {
          type: "ask_choice",
          question: "Should it be daily or weekly?",
          options: ["Daily", "Weekly"],
        },
      }).ok,
    ).toBe(true);
  });
});
