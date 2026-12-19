import { describe, expect, it } from "vitest";
import {
  selectBoardDayActivity,
  tasksForDaySnapshot,
  type TaskRow,
} from "../../src/features/board/selectors";

const base = (overrides: Partial<TaskRow> & Pick<TaskRow, "id">): TaskRow => ({
  id: overrides.id,
  boardId: overrides.boardId ?? "b1",
  title: overrides.title ?? "Task",
  notes: null,
  status: overrides.status ?? "todo",
  priority: null,
  mandatory: overrides.mandatory ?? false,
  month: null,
  localDate: overrides.localDate ?? null,
  startTime: null,
  endTime: null,
  completedAt: overrides.completedAt ?? null,
  position: "m",
});

describe("selectBoardDayActivity", () => {
  it("groups completed on date and planned open", () => {
    const tasks = [
      base({
        id: "1",
        status: "done",
        completedAt: "2025-11-20T18:00:00Z",
        localDate: "2025-11-20",
      }),
      base({ id: "2", status: "todo", localDate: "2025-11-20" }),
      base({ id: "3", status: "todo", localDate: "2025-11-21" }),
    ];
    const activity = selectBoardDayActivity(tasks, "2025-11-20", "UTC");
    expect(activity.completed.map((t) => t.id)).toEqual(["1"]);
    expect(activity.plannedOpen.map((t) => t.id)).toEqual(["2"]);
  });
});

describe("tasksForDaySnapshot", () => {
  it("dedupes by id", () => {
    const tasks = [
      base({
        id: "1",
        status: "done",
        completedAt: "2025-11-20T12:00:00Z",
        localDate: "2025-11-20",
      }),
    ];
    expect(tasksForDaySnapshot(tasks, "2025-11-20", "UTC")).toHaveLength(1);
  });
});