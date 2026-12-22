import { describe, expect, it } from "vitest";
import {
  BOARD_CHAT_MAX_CONTEXT_CHARS,
  MAX_CONTEXT_GOAL_ITEMS,
  MAX_CONTEXT_NOTES_CHARS,
  MAX_CONTEXT_TASKS,
  buildBoardChatContext,
  buildRefAliases,
  serializeBoardChatPromptContext,
  type BoardChatContextInput,
} from "../../src/features/board-chat/context";
import { buildBoardChatSystemPrompt } from "../../src/features/board-chat/prompt";

const BOARD_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOARD_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GOAL_1 = "99999999-9999-4999-8999-999999999999";

function board(id: string, name: string, position: string) {
  return {
    id,
    name,
    emoji: "🗂️",
    days: [],
    followsDay: false,
    kind: "daily" as const,
    position,
  };
}

function task(
  index: number,
  overrides: Partial<BoardChatContextInput["tasks"][number]> = {},
) {
  return {
    id: `task-${String(index).padStart(4, "0")}-0000-4000-8000-000000000000`,
    boardId: BOARD_A,
    title: `Task ${index}`,
    status: "todo" as const,
    month: null,
    localDate: null,
    startTime: null,
    endTime: null,
    mandatory: false,
    notes: null,
    position: `p${String(index).padStart(4, "0")}`,
    ...overrides,
  };
}

function goal(overrides: Partial<BoardChatContextInput["goals"] & object> = {}) {
  return {
    id: GOAL_1,
    title: "Ship Dayboard",
    goalType: "project",
    deadlineDate: "2027-01-31",
    priority: "high",
    categoryLabel: null,
    notes: "Ship the private board.",
    position: "m",
    ...overrides,
  };
}

function goalItem(index: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `item-${String(index).padStart(4, "0")}-0000-4000-8000-000000000000`,
    goalId: GOAL_1,
    title: `Milestone ${index}`,
    status: "not_started" as const,
    position: `m${String(index).padStart(4, "0")}`,
    ...overrides,
  };
}

function baseInput(): BoardChatContextInput {
  return {
    timezone: "Asia/Karachi",
    today: "2026-12-16",
    currentBoardId: BOARD_A,
    boards: [board(BOARD_B, "Weekend", "n"), board(BOARD_A, "Everyday", "m")],
    tasks: [],
    goals: [],
    goalItems: [],
  };
}

describe("board chat context", () => {
  it("orders boards by position and keeps only a valid current board", () => {
    const doc = buildBoardChatContext(baseInput());
    expect(doc.boards.map((b) => b.name)).toEqual(["Everyday", "Weekend"]);
    expect(doc.currentBoardId).toBe(BOARD_A);
    expect(doc.today).toBe("2026-12-16");
    expect(doc.truncated).toBe(false);
    expect(doc.goals).toEqual([]);

    const unknown = buildBoardChatContext({
      ...baseInput(),
      currentBoardId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    });
    expect(unknown.currentBoardId).toBeNull();
  });

  it("orders open tasks before done and cuts notes and times", () => {
    const longNotes = "n".repeat(MAX_CONTEXT_NOTES_CHARS + 50);
    const doc = buildBoardChatContext({
      ...baseInput(),
      tasks: [
        task(1, { status: "done", title: "Finished" }),
        task(2, { status: "backlog", title: "Later" }),
        task(3, {
          status: "in_progress",
          title: "Now",
          notes: `  ${longNotes}  `,
          startTime: "09:30:00",
          endTime: "10:15:00",
        }),
        task(4, { status: "todo", boardId: "unknown-board", title: "Dropped" }),
      ],
    });
    expect(doc.tasks.map((t) => t.title)).toEqual(["Now", "Later", "Finished"]);
    expect(doc.tasks[0]?.notes).toBe(
      `${"n".repeat(MAX_CONTEXT_NOTES_CHARS)}…`,
    );
    expect(doc.tasks[0]?.startTime).toBe("09:30");
    expect(doc.tasks[0]?.endTime).toBe("10:15");
  });

  it("caps the task list and keeps the prompt context under the size cap", () => {
    const tasks = Array.from({ length: 130 }, (_, i) => task(i));
    const doc = buildBoardChatContext({ ...baseInput(), tasks });
    expect(doc.tasks.length).toBeLessThanOrEqual(MAX_CONTEXT_TASKS);
    expect(doc.tasks.length).toBeGreaterThan(0);
    expect(doc.tasks[0]?.title).toBe("Task 0");
    expect(serializeBoardChatPromptContext(doc).length).toBeLessThanOrEqual(
      BOARD_CHAT_MAX_CONTEXT_CHARS,
    );
    // The prompt carries short ref ids, not the 36-character UUIDs.
    const wire = serializeBoardChatPromptContext(doc);
    expect(wire).toContain('"id":"b1"');
    expect(wire).toContain('"id":"t1"');
    expect(wire).not.toContain(BOARD_A);
    expect(wire).not.toContain("task-0000");
  });

  it("drops task notes first and keeps every task when the context is too large", () => {
    const tasks = Array.from({ length: 35 }, (_, i) =>
      task(i, {
        title: `Task number ${i} with a long name`,
        notes: "x".repeat(MAX_CONTEXT_NOTES_CHARS),
      }),
    );
    const doc = buildBoardChatContext({ ...baseInput(), tasks });
    expect(doc.truncated).toBe(true);
    expect(doc.tasks).toHaveLength(35);
    expect(doc.tasks.every((t) => t.notes === null)).toBe(true);
    expect(serializeBoardChatPromptContext(doc).length).toBeLessThanOrEqual(
      BOARD_CHAT_MAX_CONTEXT_CHARS,
    );
  });

  it("drops done tasks and then trims open tasks to stay under the cap", () => {
    const tasks = Array.from({ length: 80 }, (_, i) =>
      task(i, {
        title: "T".repeat(190),
        status: i < 5 ? "done" : "todo",
      }),
    );
    const doc = buildBoardChatContext({ ...baseInput(), tasks });
    expect(doc.truncated).toBe(true);
    expect(doc.tasks.some((t) => t.status === "done")).toBe(false);
    expect(doc.tasks.length).toBeGreaterThan(0);
    expect(doc.tasks.length).toBeLessThan(60);
    expect(serializeBoardChatPromptContext(doc).length).toBeLessThanOrEqual(
      BOARD_CHAT_MAX_CONTEXT_CHARS,
    );
  });

  it("includes active goals with selector progress and capped milestones", () => {
    const items = Array.from({ length: 30 }, (_, i) =>
      goalItem(i, { status: i < 5 ? "done" : "not_started" }),
    );
    const doc = buildBoardChatContext({
      ...baseInput(),
      goals: [goal()],
      goalItems: items,
    });
    expect(doc.goals).toHaveLength(1);
    const entry = doc.goals[0]!;
    expect(entry.id).toBe(GOAL_1);
    expect(entry.goalType).toBe("project");
    expect(entry.deadlineDate).toBe("2027-01-31");
    expect(entry.priority).toBe("high");
    expect(entry.progress).toBe("5 of 30 (17%)");
    expect(entry.items).toHaveLength(MAX_CONTEXT_GOAL_ITEMS);
    expect(entry.items[0]).toMatchObject({ title: "Milestone 0", status: "done" });

    const empty = buildBoardChatContext({ ...baseInput(), goals: [goal()] });
    expect(empty.goals[0]?.progress).toBe("Empty");
  });

  it("maps context rows to short ref ids and back", () => {
    const doc = buildBoardChatContext({
      ...baseInput(),
      tasks: [task(1, { title: "Buy milk" })],
      goals: [goal()],
      goalItems: [goalItem(1, { title: "Draft plan" })],
    });
    const aliases = buildRefAliases(doc);
    expect(aliases.boards).toEqual({ b1: BOARD_A, b2: BOARD_B });
    expect(aliases.tasks).toEqual({ t1: doc.tasks[0]!.id });
    expect(aliases.goals).toEqual({ g1: GOAL_1 });
    expect(aliases.items).toEqual({ i1_1: doc.goals[0]!.items[0]!.id });
    const wire = serializeBoardChatPromptContext(doc);
    expect(wire).toContain('"currentBoardId":"b1"');
    expect(wire).toContain('"goalType":"project"');
    expect(wire).toContain('"progress":"0 of 1 (0%)"');
  });

  it("keeps a typical owner prompt well under the slow size range", () => {
    const tasks = Array.from({ length: 20 }, (_, i) =>
      task(i, { title: `Task number ${i} with notes`, notes: "x".repeat(80) }),
    );
    const items = Array.from({ length: 10 }, (_, i) => goalItem(i));
    const doc = buildBoardChatContext({
      ...baseInput(),
      boards: [
        board(BOARD_A, "Everyday", "m"),
        board(BOARD_B, "Weekend", "n"),
        board("cccccccc-cccc-4ccc-8ccc-cccccccccccc", "Monthly", "o"),
      ],
      tasks,
      goals: [goal()],
      goalItems: items,
    });
    const system = buildBoardChatSystemPrompt(doc);
    expect(system.length).toBeLessThan(7600);
    expect(system).toContain("create_goal");
    expect(system).toContain("create_board");
  });
});
