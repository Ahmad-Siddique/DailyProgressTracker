import { describe, expect, it } from "vitest";
import {
  filterGoalRows,
  selectGoalActivity,
  selectGoalPace,
  selectGoalTaskStats,
  selectGoalsDashboard,
  sortGoalRows,
  type AnalyticsGoal,
  type AnalyticsItem,
  type GoalTaskRef,
} from "../../src/features/goals/analytics";
import type { GoalItemStatus } from "../../src/features/goals/selectors";

const AS_OF = { localDate: "2026-12-06", timezone: "Asia/Karachi" };

function item(
  id: string,
  goalId: string,
  status: GoalItemStatus,
  statusChangedAt: string,
  position = "m",
): AnalyticsItem {
  return {
    id,
    goalId,
    version: 1,
    title: id,
    status,
    position,
    statusChangedAt,
  };
}

function goal(
  id: string,
  overrides: Partial<AnalyticsGoal> = {},
): AnalyticsGoal {
  return {
    id,
    title: id,
    notes: null,
    deadlineDate: null,
    archivedAt: null,
    position: "m",
    version: 1,
    ...overrides,
  };
}

function task(
  id: string,
  goalItemId: string,
  overrides: Partial<GoalTaskRef> = {},
): GoalTaskRef {
  return {
    id,
    goalItemId,
    title: id,
    status: "todo",
    localDate: null,
    completedAt: null,
    version: 1,
    ...overrides,
  };
}

describe("selectGoalActivity", () => {
  it("buckets done items by the owner's Monday-start week", () => {
    const items = [
      item("prev-week", "g", "done", "2026-11-29T12:00:00Z"),
      item("week-start", "g", "done", "2026-11-30T12:00:00Z"),
      item("today", "g", "done", "2026-12-06T12:00:00Z"),
      item("open", "g", "in_progress", "2026-12-06T12:00:00Z"),
    ];
    const activity = selectGoalActivity(items, AS_OF);
    expect(activity.doneToday).toBe(1);
    expect(activity.doneThisWeek).toBe(2);
    expect(activity.doneLastWeek).toBe(1);
    expect(activity.doneThisMonth).toBe(1);
    expect(activity.doneLast7).toBe(2);
    expect(activity.donePrev7).toBe(1);
    expect(activity.series).toHaveLength(7);
    expect(activity.series[6]).toEqual({ date: "2026-12-06", done: 1 });
    expect(activity.lastActivityAt).toBe("2026-12-06T12:00:00Z");
  });

  it("does not count a reopened item as done", () => {
    const items = [item("reopened", "g", "in_progress", "2026-12-06T12:00:00Z")];
    expect(selectGoalActivity(items, AS_OF).doneThisWeek).toBe(0);
  });
});

describe("selectGoalPace", () => {
  const ten = Array.from({ length: 10 }, (_, index) =>
    item(`i${index}`, "g", "not_started", "2026-10-01T12:00:00Z", `p${index}`),
  );

  it("is empty with no items and complete when every item is done", () => {
    expect(selectGoalPace([], null, AS_OF)).toEqual({ state: "empty" });
    const done = ten.map((row) => ({ ...row, status: "done" as const }));
    expect(selectGoalPace(done, null, AS_OF)).toEqual({
      state: "complete",
      remaining: 0,
    });
  });

  it("omits pace without a deadline", () => {
    expect(selectGoalPace(ten, null, AS_OF)).toEqual({
      state: "no_deadline",
      remaining: 10,
    });
  });

  it("computes the weekly requirement and reports behind", () => {
    const withOneDone = ten.map((row, index) =>
      index === 0
        ? {
            ...row,
            status: "done" as const,
            statusChangedAt: "2026-10-01T12:00:00Z",
          }
        : row,
    );
    const pace = selectGoalPace(withOneDone, "2026-12-20", AS_OF);
    expect(pace).toMatchObject({
      state: "pace",
      remaining: 9,
      daysLeft: 14,
      requiredPerWeek: 4.5,
      actualPerWeek: 0,
      status: "behind",
    });
  });

  it("treats a sub-weekly requirement as on track", () => {
    const pace = selectGoalPace(ten, "2027-06-01", AS_OF);
    expect(pace.state).toBe("pace");
    if (pace.state !== "pace") return;
    expect(pace.requiredPerWeek).toBeLessThan(1);
    expect(pace.status).toBe("on_track");
  });

  it("reports overdue after the deadline", () => {
    const pace = selectGoalPace(ten, "2026-12-01", AS_OF);
    expect(pace).toMatchObject({
      state: "pace",
      daysLeft: -5,
      requiredPerWeek: null,
      status: "overdue",
    });
  });
});

describe("selectGoalTaskStats", () => {
  it("counts open, overdue, due today and completed-this-week links", () => {
    const stats = selectGoalTaskStats(
      [
        task("overdue", "i1", { localDate: "2026-12-04" }),
        task("today", "i1", { localDate: "2026-12-06" }),
        task("later", "i1", { localDate: "2027-01-01", status: "in_progress" }),
        task("done", "i1", {
          status: "done",
          completedAt: "2026-12-02T12:00:00Z",
        }),
        task("old-done", "i1", {
          status: "done",
          completedAt: "2026-11-01T12:00:00Z",
        }),
      ],
      AS_OF,
    );
    expect(stats).toEqual({
      total: 5,
      open: 3,
      overdue: 1,
      dueToday: 1,
      done: 2,
      doneThisWeek: 1,
    });
  });
});

describe("selectGoalsDashboard", () => {
  const goals = [
    goal("overdue", { title: "Ship it", deadlineDate: "2026-12-01", position: "a" }),
    goal("soon", { title: "Launch", deadlineDate: "2026-12-10", position: "b" }),
    goal("stalled", { title: "Learn", position: "c" }),
    goal("archived", { title: "Old", archivedAt: "2026-11-01T12:00:00Z", position: "d" }),
  ];
  const items = [
    item("a1", "overdue", "not_started", "2026-11-01T12:00:00Z", "a1"),
    item("a2", "overdue", "done", "2026-11-15T12:00:00Z", "a2"),
    item("b1", "soon", "in_progress", "2026-12-05T12:00:00Z", "b1"),
    item("c1", "stalled", "in_progress", "2026-10-01T12:00:00Z", "c1"),
    item("c2", "stalled", "not_started", "2026-12-06T12:00:00Z", "c2"),
    item("d1", "archived", "done", "2026-11-01T12:00:00Z", "d1"),
  ];
  const tasks = [
    task("t1", "c1", { localDate: "2026-12-04" }),
    task("t2", "c2", { localDate: "2026-12-06" }),
  ];

  const dashboard = selectGoalsDashboard({
    goals,
    items,
    tasks,
    asOf: AS_OF,
  });

  it("counts only active goals in the totals", () => {
    expect(dashboard.totals.activeGoals).toBe(3);
    expect(dashboard.totals.archivedGoals).toBe(1);
    expect(dashboard.totals.items).toBe(5);
    expect(dashboard.totals.done).toBe(1);
    expect(dashboard.totals.percent).toBe(20);
    expect(dashboard.totals.atRiskGoals).toBe(3);
    expect(dashboard.taskTotals).toMatchObject({
      total: 2,
      open: 2,
      overdue: 1,
      dueToday: 1,
    });
  });

  it("keeps archived goals as rows with their progress", () => {
    const archived = dashboard.rows.find((row) => row.goal.id === "archived");
    expect(archived?.progressText).toBe("1 of 1 (100%)");
    expect(archived?.progressStatus).toBe("complete");
  });

  it("picks the first non-done item as next up", () => {
    const stalled = dashboard.rows.find((row) => row.goal.id === "stalled");
    expect(stalled?.nextUp).toEqual({
      id: "c1",
      title: "c1",
      status: "in_progress",
    });
  });

  it("ranks overdue, due-soon, then stalled attention rows", () => {
    expect(dashboard.attention.map((row) => row.reason)).toEqual([
      "overdue",
      "due_soon",
      "stalled",
    ]);
    expect(dashboard.attention[0]?.detail).toBe("5d overdue");
    expect(dashboard.attention[1]?.detail).toBe("due in 4d");
    expect(dashboard.attention[2]).toMatchObject({
      itemId: "c1",
      itemVersion: 1,
      goalId: "stalled",
    });
  });

  it("does not repeat stalled items for goals already flagged by deadline", () => {
    const deadlineGoals = new Set(["overdue", "soon"]);
    const repeated = dashboard.attention.filter(
      (row) => row.reason === "stalled" && deadlineGoals.has(row.goalId),
    );
    expect(repeated).toHaveLength(0);
  });
});

describe("filterGoalRows and sortGoalRows", () => {
  const dashboard = selectGoalsDashboard({
    goals: [
      goal("a", { title: "Alpha", notes: "gym habit", position: "a" }),
      goal("b", { title: "Beta", deadlineDate: "2026-12-01", position: "b" }),
      goal("c", { title: "Gamma", position: "c" }),
    ],
    items: [
      item("a1", "a", "done", "2026-12-01T12:00:00Z", "a1"),
      item("b1", "b", "not_started", "2026-11-01T12:00:00Z", "b1"),
      item("c1", "c", "in_progress", "2026-11-01T12:00:00Z", "c1"),
    ],
    tasks: [],
    asOf: AS_OF,
  });

  it("searches title and notes", () => {
    expect(filterGoalRows(dashboard.rows, { query: "gym" })).toHaveLength(1);
    expect(filterGoalRows(dashboard.rows, { query: "beta" })[0]?.goal.id).toBe(
      "b",
    );
    expect(filterGoalRows(dashboard.rows, { query: "nothing" })).toHaveLength(0);
  });

  it("applies filters together", () => {
    expect(
      filterGoalRows(dashboard.rows, { filters: ["complete"] }).map(
        (row) => row.goal.id,
      ),
    ).toEqual(["a"]);
    expect(
      filterGoalRows(dashboard.rows, { filters: ["at_risk"] }).map(
        (row) => row.goal.id,
      ),
    ).toEqual(["b", "c"]);
  });

  it("sorts by order, deadline, progress and activity", () => {
    expect(sortGoalRows(dashboard.rows, "order").map((row) => row.goal.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(
      sortGoalRows(dashboard.rows, "deadline").map((row) => row.goal.id),
    ).toEqual(["b", "a", "c"]);
    expect(
      sortGoalRows(dashboard.rows, "progress").map((row) => row.goal.id),
    ).toEqual(["a", "b", "c"]);
  });
});
