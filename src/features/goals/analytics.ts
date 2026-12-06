import {
  daysBetweenLocalDates,
  localDateInTimezone,
  shiftLocalDate,
  weekStartFromLocalDate,
} from "../../lib/clock";
import {
  formatGoalProgress,
  selectGoalProgress,
  selectGoalProgressStatus,
  selectStalledItems,
  summarizeItemStatuses,
  type GoalItemRow,
  type GoalItemStatus,
  type GoalProgress,
  type GoalProgressStatus,
} from "./selectors";
import { selectHabitGoal, type HabitStats } from "./habit";
import {
  formatMoneyAmount,
  selectMoneyGoal,
  type MoneyGoalStats,
} from "./money";
import {
  GOAL_TYPE_ORDER,
  goalTypeLabel,
  normalizeGoalType,
  type CustomField,
  type GoalCadence,
  type GoalEntryRow,
  type GoalPriority,
  type GoalType,
} from "./types";

export type AnalyticsEntry = GoalEntryRow & { version: number };

/** A goal item with the columns the dashboard needs from its row. */
export type AnalyticsItem = GoalItemRow & {
  goalId: string;
  version: number;
};

export type GoalTaskRef = {
  id: string;
  title: string;
  status: string;
  localDate: string | null;
  completedAt: string | null;
  goalItemId: string;
  version: number;
};

export type AnalyticsGoal = {
  id: string;
  title: string;
  notes: string | null;
  deadlineDate: string | null;
  archivedAt: string | null;
  position: string;
  version: number;
  goalType?: GoalType;
  categoryLabel?: string | null;
  currency?: "PKR" | "USD" | null;
  targetMinor?: bigint | null;
  openingMinor?: bigint;
  cadence?: GoalCadence | null;
  startDate?: string | null;
  targetValue?: number | null;
  unit?: string | null;
  priority?: GoalPriority | null;
  customFields?: CustomField[];
};

export type GoalsAsOf = { localDate: string; timezone: string };

function ordered(items: GoalItemRow[]): GoalItemRow[] {
  return [...items].sort((a, b) =>
    a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
  );
}

function countStatuses(
  items: GoalItemRow[],
): Record<GoalItemStatus, number> {
  const counts: Record<GoalItemStatus, number> = {
    not_started: 0,
    in_progress: 0,
    practicing: 0,
    done: 0,
  };
  for (const item of items) counts[item.status] += 1;
  return counts;
}

function weekBounds(localDate: string) {
  const start = weekStartFromLocalDate(localDate);
  return { start, end: shiftLocalDate(start, 6) };
}

function doneOnLocalDate(
  item: GoalItemRow,
  timezone: string,
): string | null {
  if (item.status !== "done") return null;
  return localDateInTimezone(item.statusChangedAt, timezone);
}

function daysSinceChange(item: GoalItemRow, asOf: GoalsAsOf): number | null {
  const day = localDateInTimezone(item.statusChangedAt, asOf.timezone);
  if (!day) return null;
  return daysBetweenLocalDates(day, asOf.localDate);
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

export type GoalActivity = {
  doneToday: number;
  doneThisWeek: number;
  doneLastWeek: number;
  doneThisMonth: number;
  doneLast7: number;
  donePrev7: number;
  lastActivityAt: string | null;
  series: Array<{ date: string; done: number }>;
};

/**
 * "Done" counts are the current snapshot (A-17): an item that was reopened no
 * longer counts, even though it was marked done inside the window.
 */
export function selectGoalActivity(
  items: GoalItemRow[],
  asOf: GoalsAsOf,
): GoalActivity {
  const { localDate, timezone } = asOf;
  const week = weekBounds(localDate);
  const prevWeekStart = shiftLocalDate(week.start, -7);
  const prevWeekEnd = shiftLocalDate(week.start, -1);
  const last7Start = shiftLocalDate(localDate, -6);
  const prev7Start = shiftLocalDate(localDate, -13);
  const prev7End = shiftLocalDate(localDate, -7);
  const month = localDate.slice(0, 7);

  const series = new Map<string, number>();
  for (let i = 6; i >= 0; i -= 1) series.set(shiftLocalDate(localDate, -i), 0);

  let doneToday = 0;
  let doneThisWeek = 0;
  let doneLastWeek = 0;
  let doneThisMonth = 0;
  let doneLast7 = 0;
  let donePrev7 = 0;
  let lastActivityAt: string | null = null;

  for (const item of items) {
    if (lastActivityAt === null || item.statusChangedAt > lastActivityAt) {
      lastActivityAt = item.statusChangedAt;
    }
    const day = doneOnLocalDate(item, timezone);
    if (!day) continue;
    if (day === localDate) doneToday += 1;
    if (day >= week.start && day <= week.end) doneThisWeek += 1;
    else if (day >= prevWeekStart && day <= prevWeekEnd) doneLastWeek += 1;
    if (day.startsWith(month)) doneThisMonth += 1;
    if (day >= last7Start && day <= localDate) {
      doneLast7 += 1;
      series.set(day, (series.get(day) ?? 0) + 1);
    } else if (day >= prev7Start && day <= prev7End) {
      donePrev7 += 1;
    }
  }

  return {
    doneToday,
    doneThisWeek,
    doneLastWeek,
    doneThisMonth,
    doneLast7,
    donePrev7,
    lastActivityAt,
    series: [...series].map(([date, done]) => ({ date, done })),
  };
}

// ---------------------------------------------------------------------------
// Pace
// ---------------------------------------------------------------------------

export type GoalPace =
  | { state: "empty" }
  | { state: "complete"; remaining: 0 }
  | { state: "no_deadline"; remaining: number }
  | {
      state: "pace";
      remaining: number;
      daysLeft: number;
      requiredPerWeek: number | null;
      actualPerWeek: number;
      status: "overdue" | "behind" | "on_track";
    };

/**
 * The weekly rate needed to finish by the deadline, compared with the rate of
 * items that moved to done in the last 14 days. A goal needing less than one
 * item a week counts as on track regardless of recent activity.
 */
export function selectGoalPace(
  items: GoalItemRow[],
  deadlineDate: string | null,
  asOf: GoalsAsOf,
): GoalPace {
  if (items.length === 0) return { state: "empty" };
  const done = items.filter((item) => item.status === "done").length;
  const remaining = items.length - done;
  if (remaining === 0) return { state: "complete", remaining: 0 };

  const doneLast14 = items.filter((item) => {
    if (item.status !== "done") return false;
    const days = daysSinceChange(item, asOf);
    return days != null && days >= 0 && days <= 14;
  }).length;
  const actualPerWeek = Math.round((doneLast14 / 2) * 10) / 10;

  if (!deadlineDate) return { state: "no_deadline", remaining };

  const daysLeft = daysBetweenLocalDates(asOf.localDate, deadlineDate);
  if (daysLeft < 0) {
    return {
      state: "pace",
      remaining,
      daysLeft,
      requiredPerWeek: null,
      actualPerWeek,
      status: "overdue",
    };
  }

  const requiredPerWeek =
    Math.round((remaining / Math.max(daysLeft, 1)) * 7 * 10) / 10;
  const status =
    requiredPerWeek < 1 || actualPerWeek + 0.001 >= requiredPerWeek
      ? "on_track"
      : "behind";

  return {
    state: "pace",
    remaining,
    daysLeft,
    requiredPerWeek,
    actualPerWeek,
    status,
  };
}

// ---------------------------------------------------------------------------
// Linked tasks
// ---------------------------------------------------------------------------

export type GoalTaskStats = {
  total: number;
  open: number;
  overdue: number;
  dueToday: number;
  done: number;
  doneThisWeek: number;
};

export function selectGoalTaskStats(
  tasks: GoalTaskRef[],
  asOf: GoalsAsOf,
): GoalTaskStats {
  const week = weekBounds(asOf.localDate);
  const stats: GoalTaskStats = {
    total: tasks.length,
    open: 0,
    overdue: 0,
    dueToday: 0,
    done: 0,
    doneThisWeek: 0,
  };
  for (const task of tasks) {
    if (task.status === "done") {
      stats.done += 1;
      const day = task.completedAt
        ? localDateInTimezone(task.completedAt, asOf.timezone)
        : task.localDate;
      if (day && day >= week.start && day <= asOf.localDate) {
        stats.doneThisWeek += 1;
      }
      continue;
    }
    stats.open += 1;
    if (task.localDate && task.localDate < asOf.localDate) stats.overdue += 1;
    else if (task.localDate === asOf.localDate) stats.dueToday += 1;
  }
  return stats;
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export type GoalDeadlineState = {
  state: "none" | "future" | "due_soon" | "overdue";
  daysLeft: number | null;
};

function deadlineState(
  deadlineDate: string | null,
  today: string,
): GoalDeadlineState {
  if (!deadlineDate) return { state: "none", daysLeft: null };
  const daysLeft = daysBetweenLocalDates(today, deadlineDate);
  if (daysLeft < 0) return { state: "overdue", daysLeft };
  if (daysLeft <= 7) return { state: "due_soon", daysLeft };
  return { state: "future", daysLeft };
}

export type GoalDashboardRow = {
  goal: AnalyticsGoal;
  type: GoalType;
  typeLabel: string;
  percent: number | null;
  headline: string;
  money: MoneyGoalStats | null;
  habit: HabitStats | null;
  progress: GoalProgress;
  progressText: string;
  progressStatus: GoalProgressStatus;
  itemSummary: string;
  counts: Record<GoalItemStatus, number>;
  pace: GoalPace;
  activity: GoalActivity;
  taskStats: GoalTaskStats;
  stalledItemIds: string[];
  stalledCount: number;
  deadline: GoalDeadlineState;
  atRisk: boolean;
  nextUp: { id: string; title: string; status: GoalItemStatus } | null;
};

export type GoalAttentionReason =
  | "overdue"
  | "due_soon"
  | "money_behind"
  | "habit_gap"
  | "stalled";

export type GoalAttentionRow = {
  goalId: string;
  goalTitle: string;
  itemId: string | null;
  itemTitle: string | null;
  itemVersion: number | null;
  reason: GoalAttentionReason;
  detail: string;
};

export type GoalsDashboard = {
  totals: {
    activeGoals: number;
    archivedGoals: number;
    goalsWithItems: number;
    items: number;
    done: number;
    inProgress: number;
    practicing: number;
    notStarted: number;
    percent: number;
    emptyGoals: number;
    completeGoals: number;
    atRiskGoals: number;
    byType: Record<GoalType, number>;
    moneyGoals: number;
    moneySavedByCurrency: Record<"PKR" | "USD", bigint>;
    moneyTargetByCurrency: Record<"PKR" | "USD", bigint>;
    habitCheckInsThisWeek: number;
  };
  activity: GoalActivity;
  taskTotals: GoalTaskStats;
  attention: GoalAttentionRow[];
  rows: GoalDashboardRow[];
};

export function selectGoalsDashboard(params: {
  goals: AnalyticsGoal[];
  items: AnalyticsItem[];
  tasks: GoalTaskRef[];
  entries?: AnalyticsEntry[];
  asOf: GoalsAsOf;
}): GoalsDashboard {
  const { goals, items, tasks, asOf } = params;
  const entries = params.entries ?? [];

  const itemsByGoal = new Map<string, AnalyticsItem[]>();
  for (const item of items) {
    const list = itemsByGoal.get(item.goalId) ?? [];
    list.push(item);
    itemsByGoal.set(item.goalId, list);
  }
  const itemById = new Map(items.map((item) => [item.id, item]));

  const tasksByGoal = new Map<string, GoalTaskRef[]>();
  for (const task of tasks) {
    const owner = itemById.get(task.goalItemId);
    if (!owner) continue;
    const list = tasksByGoal.get(owner.goalId) ?? [];
    list.push(task);
    tasksByGoal.set(owner.goalId, list);
  }

  const entriesByGoal = new Map<string, AnalyticsEntry[]>();
  for (const entry of entries) {
    const list = entriesByGoal.get(entry.goalId) ?? [];
    list.push(entry);
    entriesByGoal.set(entry.goalId, list);
  }

  const rows: GoalDashboardRow[] = goals.map((goal) => {
    const type = normalizeGoalType(goal.goalType);
    const goalItems = ordered(itemsByGoal.get(goal.id) ?? []);
    const goalTasks = tasksByGoal.get(goal.id) ?? [];
    const goalEntries = entriesByGoal.get(goal.id) ?? [];
    const progress = selectGoalProgress(goalItems);
    const links = goalTasks.map((task) => ({
      goalItemId: task.goalItemId,
      id: task.id,
      status: task.status,
      localDate: task.localDate,
    }));
    const stalled = selectStalledItems(goalItems, links, goal.deadlineDate, {
      localDate: asOf.localDate,
    });
    const deadline = deadlineState(goal.deadlineDate, asOf.localDate);
    const nextUp = goalItems.find((item) => item.status !== "done") ?? null;

    const money =
      type === "money"
        ? selectMoneyGoal(
            {
              id: goal.id,
              title: goal.title,
              currency: goal.currency ?? "PKR",
              targetMinor: goal.targetMinor ?? 1n,
              openingMinor: goal.openingMinor ?? 0n,
              cadence: goal.cadence ?? null,
              deadlineDate: goal.deadlineDate,
              startDate: goal.startDate ?? null,
            },
            goalEntries,
            asOf,
          )
        : null;
    const habit =
      type === "habit"
        ? selectHabitGoal(
            {
              id: goal.id,
              cadence: goal.cadence ?? "daily",
              targetValue: goal.targetValue ?? 1,
              unit: goal.unit ?? null,
            },
            goalEntries,
            asOf,
          )
        : null;

    const percent = money
      ? money.percent
      : habit
        ? Math.min(
            100,
            Math.round((habit.thisPeriod / habit.targetPerPeriod) * 100),
          )
        : progress.state === "ratio"
          ? progress.percent
          : null;
    const headline = money
      ? `${formatMoneyAmount(money.savedMinor, money.currency)} of ${formatMoneyAmount(money.targetMinor, money.currency)}`
      : habit
        ? `${habit.thisPeriod} of ${habit.targetPerPeriod} ${habit.cadence === "weekly" ? "this week" : "today"}`
        : formatGoalProgress(progress);
    const progressStatus = money
      ? money.state === "complete"
        ? "complete"
        : money.state === "not_started"
          ? "empty"
          : "in_progress"
      : habit
        ? habit.periodMet
          ? "complete"
          : habit.checkIns === 0
            ? "empty"
            : "in_progress"
        : selectGoalProgressStatus(progress);

    return {
      goal,
      type,
      typeLabel: goalTypeLabel(type),
      percent,
      headline,
      money,
      habit,
      progress,
      progressText: headline,
      progressStatus,
      itemSummary: money
        ? `${money.state === "complete" ? "Funded" : `${formatMoneyAmount(money.remainingMinor, money.currency)} to go`}`
        : habit
          ? `${habit.currentStreak} ${habit.cadence === "weekly" ? "week" : "day"} streak`
          : summarizeItemStatuses(goalItems),
      counts: countStatuses(goalItems),
      pace: selectGoalPace(goalItems, goal.deadlineDate, asOf),
      activity: selectGoalActivity(goalItems, asOf),
      taskStats: selectGoalTaskStats(goalTasks, asOf),
      stalledItemIds: stalled.map((item) => item.id),
      stalledCount: stalled.length,
      deadline,
      atRisk:
        stalled.length > 0 ||
        deadline.state === "overdue" ||
        deadline.state === "due_soon" ||
        money?.state === "behind" ||
        money?.state === "overdue" ||
        (habit != null &&
          !habit.periodMet &&
          (habit.daysSinceLastCheckIn ?? 99) >
            (habit.cadence === "weekly" ? 7 : 2)),
      nextUp: nextUp
        ? { id: nextUp.id, title: nextUp.title, status: nextUp.status }
        : null,
    };
  });

  const activeRows = rows.filter((row) => row.goal.archivedAt == null);
  const activeGoalIds = new Set(activeRows.map((row) => row.goal.id));
  const activeItems = items.filter((item) => activeGoalIds.has(item.goalId));
  const activeTasks = tasks.filter((task) => {
    const owner = itemById.get(task.goalItemId);
    return owner != null && activeGoalIds.has(owner.goalId);
  });

  const counts = countStatuses(activeItems);
  const itemsCount = activeItems.length;
  const percent = itemsCount ? Math.round((counts.done / itemsCount) * 100) : 0;

  const byType = GOAL_TYPE_ORDER.reduce(
    (out, type) => {
      out[type] = activeRows.filter((row) => row.type === type).length;
      return out;
    },
    {} as Record<GoalType, number>,
  );
  const moneyRows = activeRows.filter(
    (row): row is GoalDashboardRow & { money: MoneyGoalStats } => row.money != null,
  );
  const moneySavedByCurrency: Record<"PKR" | "USD", bigint> = {
    PKR: 0n,
    USD: 0n,
  };
  const moneyTargetByCurrency: Record<"PKR" | "USD", bigint> = {
    PKR: 0n,
    USD: 0n,
  };
  for (const row of moneyRows) {
    moneySavedByCurrency[row.money.currency] += row.money.savedMinor;
    moneyTargetByCurrency[row.money.currency] += row.money.targetMinor;
  }
  const habitCheckInsThisWeek = activeRows.reduce(
    (sum, row) => sum + (row.habit?.thisWeek ?? 0),
    0,
  );

  const overdueRows = activeRows
    .filter((row) => row.deadline.state === "overdue")
    .sort((a, b) => (a.deadline.daysLeft ?? 0) - (b.deadline.daysLeft ?? 0));
  const soonRows = activeRows
    .filter((row) => row.deadline.state === "due_soon")
    .sort((a, b) => (a.deadline.daysLeft ?? 0) - (b.deadline.daysLeft ?? 0));

  const attention: GoalAttentionRow[] = [];
  for (const row of overdueRows) {
    attention.push({
      goalId: row.goal.id,
      goalTitle: row.goal.title,
      itemId: null,
      itemTitle: null,
      itemVersion: null,
      reason: "overdue",
      detail: `${Math.abs(row.deadline.daysLeft ?? 0)}d overdue`,
    });
  }
  for (const row of soonRows) {
    attention.push({
      goalId: row.goal.id,
      goalTitle: row.goal.title,
      itemId: null,
      itemTitle: null,
      itemVersion: null,
      reason: "due_soon",
      detail:
        row.deadline.daysLeft === 0
          ? "due today"
          : `due in ${row.deadline.daysLeft}d`,
    });
  }

  const moneyBehind = activeRows
    .filter(
      (row) =>
        row.money != null &&
        (row.money.state === "behind" || row.money.state === "overdue") &&
        row.deadline.state !== "overdue" &&
        row.deadline.state !== "due_soon",
    )
    .sort(
      (a, b) =>
        Number(a.money?.remainingMinor ?? 0n) -
        Number(b.money?.remainingMinor ?? 0n),
    );
  for (const row of moneyBehind) {
    attention.push({
      goalId: row.goal.id,
      goalTitle: row.goal.title,
      itemId: null,
      itemTitle: null,
      itemVersion: null,
      reason: "money_behind",
      detail: `${formatMoneyAmount(row.money!.remainingMinor, row.money!.currency)} left`,
    });
  }

  const habitBehind = activeRows.filter(
    (row) =>
      row.habit != null &&
      !row.habit.periodMet &&
      (row.habit.daysSinceLastCheckIn ?? 99) >
        (row.habit.cadence === "weekly" ? 7 : 2) &&
      row.deadline.state !== "overdue" &&
      row.deadline.state !== "due_soon",
  );
  for (const row of habitBehind) {
    attention.push({
      goalId: row.goal.id,
      goalTitle: row.goal.title,
      itemId: null,
      itemTitle: null,
      itemVersion: null,
      reason: "habit_gap",
      detail: `${row.habit!.thisPeriod} of ${row.habit!.targetPerPeriod} ${row.habit!.cadence === "weekly" ? "this week" : "today"}`,
    });
  }

  const stalledCandidates = activeRows
    .filter(
      (row) =>
        row.type !== "money" &&
        row.type !== "habit" &&
        row.deadline.state !== "overdue" &&
        row.deadline.state !== "due_soon",
    )
    .flatMap((row) =>
      row.stalledItemIds
        .map((itemId) => {
          const item = itemById.get(itemId);
          if (!item) return null;
          return { row, item, days: daysSinceChange(item, asOf) ?? 0 };
        })
        .filter((entry): entry is { row: GoalDashboardRow; item: AnalyticsItem; days: number } => entry != null),
    )
    .sort((a, b) => b.days - a.days);

  for (const entry of stalledCandidates) {
    attention.push({
      goalId: entry.row.goal.id,
      goalTitle: entry.row.goal.title,
      itemId: entry.item.id,
      itemTitle: entry.item.title,
      itemVersion: entry.item.version,
      reason: "stalled",
      detail: `stalled ${entry.days}d`,
    });
  }

  return {
    totals: {
      activeGoals: activeRows.length,
      archivedGoals: rows.length - activeRows.length,
      goalsWithItems: activeRows.filter((row) => row.progress.state === "ratio")
        .length,
      items: itemsCount,
      done: counts.done,
      inProgress: counts.in_progress,
      practicing: counts.practicing,
      notStarted: counts.not_started,
      percent,
      emptyGoals: activeRows.filter((row) => row.progressStatus === "empty")
        .length,
      completeGoals: activeRows.filter(
        (row) => row.progressStatus === "complete",
      ).length,
      atRiskGoals: activeRows.filter((row) => row.atRisk).length,
      byType,
      moneyGoals: moneyRows.length,
      moneySavedByCurrency,
      moneyTargetByCurrency,
      habitCheckInsThisWeek,
    },
    activity: selectGoalActivity(activeItems, asOf),
    taskTotals: selectGoalTaskStats(activeTasks, asOf),
    attention: attention.slice(0, 5),
    rows,
  };
}

// ---------------------------------------------------------------------------
// Filtering and sorting
// ---------------------------------------------------------------------------

export type GoalFilter = "at_risk" | "due_soon" | "empty" | "complete";
export type GoalSort = "order" | "deadline" | "progress" | "activity";

export function filterGoalRows(
  rows: GoalDashboardRow[],
  options: { query?: string; filters?: GoalFilter[]; types?: GoalType[] },
): GoalDashboardRow[] {
  const query = (options.query ?? "").trim().toLowerCase();
  const filters = options.filters ?? [];
  const types = options.types ?? [];
  return rows.filter((row) => {
    if (types.length > 0 && !types.includes(row.type)) return false;
    if (query) {
      const haystack = `${row.goal.title}\n${row.goal.notes ?? ""}\n${row.goal.categoryLabel ?? ""}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    for (const filter of filters) {
      if (filter === "at_risk" && !row.atRisk) return false;
      if (
        filter === "due_soon" &&
        row.deadline.state !== "due_soon" &&
        row.deadline.state !== "overdue"
      ) {
        return false;
      }
      if (filter === "empty" && row.progress.state !== "empty") return false;
      if (filter === "complete" && row.progressStatus !== "complete") {
        return false;
      }
    }
    return true;
  });
}

function progressPercent(row: GoalDashboardRow): number {
  if (row.percent != null) return row.percent;
  return row.progress.state === "ratio" ? row.progress.percent : -1;
}

export function sortGoalRows(
  rows: GoalDashboardRow[],
  sort: GoalSort,
): GoalDashboardRow[] {
  const copy = [...rows];
  const byPosition = (a: GoalDashboardRow, b: GoalDashboardRow) =>
    a.goal.position.localeCompare(b.goal.position);
  if (sort === "deadline") {
    copy.sort(
      (a, b) =>
        (a.goal.deadlineDate ?? "9999-12-31").localeCompare(
          b.goal.deadlineDate ?? "9999-12-31",
        ) || byPosition(a, b),
    );
  } else if (sort === "progress") {
    copy.sort(
      (a, b) => progressPercent(b) - progressPercent(a) || byPosition(a, b),
    );
  } else if (sort === "activity") {
    copy.sort(
      (a, b) =>
        (b.activity.lastActivityAt ?? "").localeCompare(
          a.activity.lastActivityAt ?? "",
        ) || byPosition(a, b),
    );
  } else {
    copy.sort(byPosition);
  }
  return copy;
}
