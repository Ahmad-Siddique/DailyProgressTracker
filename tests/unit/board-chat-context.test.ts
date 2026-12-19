import { describe, expect, it } from "vitest";
import { canonicalJson } from "../../src/features/ai/canonical";
import {
  BOARD_CHAT_MAX_CONTEXT_CHARS,
  MAX_CONTEXT_NOTES_CHARS,
  MAX_CONTEXT_TASKS,
  buildBoardChatContext,
  type BoardChatContextInput,
} from "../../src/features/board-chat/context";

const BOARD_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOARD_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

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
    id: `task-${index}`,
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

function baseInput(): BoardChatContextInput {
  return {
    timezone: "Asia/Karachi",
    today: "2026-12-16",
    currentBoardId: BOARD_A,
    boards: [board(BOARD_B, "Weekend", "n"), board(BOARD_A, "Everyday", "m")],
    tasks: [],
  };
}

describe("board chat context", () => {
  it("orders boards by position and keeps only a valid current board", () => {
    const doc = buildBoardChatContext(baseInput());
    expect(doc.boards.map((b) => b.name)).toEqual(["Everyday", "Weekend"]);
    expect(doc.currentBoardId).toBe(BOARD_A);
    expect(doc.today).toBe("2026-12-16");
    expect(doc.truncated).toBe(false);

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

  it("caps the task list at 100 and keeps the newest order", () => {
    const tasks = Array.from({ length: 130 }, (_, i) => task(i));
    const doc = buildBoardChatContext({ ...baseInput(), tasks });
    expect(doc.tasks.length).toBeLessThanOrEqual(MAX_CONTEXT_TASKS);
    expect(doc.tasks.length).toBeGreaterThan(0);
    expect(doc.tasks[0]?.title).toBe("Task 0");
    expect(canonicalJson(doc).length).toBeLessThanOrEqual(
      BOARD_CHAT_MAX_CONTEXT_CHARS,
    );
  });

  it("drops notes first and keeps every task when the context is too large", () => {
    const tasks = Array.from({ length: 55 }, (_, i) =>
      task(i, {
        title: `Task number ${i} with a long name`,
        notes: "x".repeat(MAX_CONTEXT_NOTES_CHARS),
      }),
    );
    const notesChars = tasks.reduce((sum, entry) => sum + (entry.notes?.length ?? 0), 0);
    const doc = buildBoardChatContext({ ...baseInput(), tasks });
    expect(doc.truncated).toBe(true);
    expect(doc.tasks).toHaveLength(55);
    expect(notesChars).toBeGreaterThan(6000);
    expect(doc.tasks.every((t) => t.notes === null || t.notes === undefined)).toBe(
      true,
    );
    expect(canonicalJson(doc).length).toBeLessThanOrEqual(
      BOARD_CHAT_MAX_CONTEXT_CHARS,
    );
  });

  it("drops done tasks and then trims open tasks to stay under the cap", () => {
    const tasks = Array.from({ length: 60 }, (_, i) =>
      task(i, {
        title: "T".repeat(190),
        status: i < 5 ? "done" : "todo",
      }),
    );
    const doc = buildBoardChatContext({ ...baseInput(), tasks });
    expect(doc.truncated).toBe(true);
    expect(doc.tasks.some((t) => t.status === "done")).toBe(false);
    expect(doc.tasks.length).toBeGreaterThan(0);
    expect(doc.tasks.length).toBeLessThan(55);
    expect(canonicalJson(doc).length).toBeLessThanOrEqual(
      BOARD_CHAT_MAX_CONTEXT_CHARS,
    );
  });
});
