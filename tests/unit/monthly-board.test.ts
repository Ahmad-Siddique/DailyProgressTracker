import { describe, expect, it } from "vitest";
import {
  buildMonthSnapshot,
  currentMonthKey,
  filterBoardMonthTasks,
  isMonthKey,
  monthLabel,
  summarizeMonth,
  type MonthTaskLike,
} from "../../src/features/board/monthly";
import type { TaskStatus } from "../../src/features/board/selectors";

type Row = MonthTaskLike & { id: string; boardId: string };

function row(
  id: string,
  overrides: Partial<Row> = {},
): Row {
  return {
    id,
    boardId: "board-monthly",
    title: id,
    status: "todo" as TaskStatus,
    notes: null,
    mandatory: false,
    month: "2026-12",
    completedAt: null,
    ...overrides,
  };
}

describe("monthly board helpers", () => {
  it("checks and labels month keys", () => {
    expect(isMonthKey("2026-12")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-1")).toBe(false);
    expect(isMonthKey(null)).toBe(false);
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(monthLabel("2027-01")).toBe("January 2027");
    expect(monthLabel("weird")).toBe("weird");
    expect(currentMonthKey("2026-12-19")).toBe("2026-12");
  });

  it("filters tasks by board and month", () => {
    const tasks = [
      row("a"),
      row("b", { month: "2027-01" }),
      row("c", { boardId: "other" }),
      row("d", { month: null }),
    ];
    expect(
      filterBoardMonthTasks(tasks, "board-monthly", "2026-12").map((t) => t.id),
    ).toEqual(["a"]);
  });

  it("builds a snapshot in done, in progress, todo, backlog order", () => {
    const tasks = [
      row("backlog", { status: "backlog", title: "Later" }),
      row("todo", { status: "todo", title: "Soon" }),
      row("done", { status: "done", title: "Bought", mandatory: true }),
      row("progress", { status: "in_progress", title: "Saving" }),
      row("other-month", { month: "2027-01" }),
    ];
    const snapshot = buildMonthSnapshot(tasks, "board-monthly", "2026-12");
    expect(snapshot.map((item) => item.taskId)).toEqual([
      "done",
      "progress",
      "todo",
      "backlog",
    ]);
    expect(snapshot[0]).toMatchObject({
      title: "Bought",
      mandatory: true,
      month: "2026-12",
    });
  });

  it("summarizes counts, mandatory progress and percentage", () => {
    const summary = summarizeMonth([
      { status: "done", mandatory: true },
      { status: "done" },
      { status: "in_progress", mandatory: true },
      { status: "todo" },
      { status: "backlog" },
    ]);
    expect(summary).toEqual({
      total: 5,
      done: 2,
      open: 3,
      backlog: 1,
      todo: 1,
      inProgress: 1,
      mandatoryDone: 1,
      mandatoryLeft: 1,
      percent: 40,
    });
    expect(summarizeMonth([]).percent).toBe(0);
  });
});
