import {
  daysBetweenLocalDates,
  shiftLocalDate,
  weekStartFromLocalDate,
} from "@/lib/clock";
import type { GoalCadence, GoalEntryRow } from "./types";

export type HabitGoal = {
  id: string;
  cadence: GoalCadence | null;
  targetValue: number | null;
  unit: string | null;
};

export type HabitStats = {
  goalId: string;
  cadence: "daily" | "weekly";
  targetPerPeriod: number;
  checkIns: number;
  currentStreak: number;
  bestStreak: number;
  thisPeriod: number;
  thisWeek: number;
  thisMonth: number;
  periodMet: boolean;
  lastCheckIn: string | null;
  daysSinceLastCheckIn: number | null;
  latestQuantity: number | null;
  totalQuantity: number;
  series: Array<{ date: string; checked: boolean; quantity: number | null }>;
};

type AsOf = { localDate: string };

function checkInEntries(entries: GoalEntryRow[]): GoalEntryRow[] {
  return entries.filter((entry) => entry.kind === "check_in");
}

function uniqueDates(entries: GoalEntryRow[]): string[] {
  return [...new Set(entries.map((entry) => entry.occurredOn))].sort();
}

function dailyBestStreak(dates: string[]): number {
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const date of dates) {
    run = previous && daysBetweenLocalDates(previous, date) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  }
  return best;
}

function weeklyBestStreak(dates: string[]): number {
  const weeks = [...new Set(dates.map((date) => weekStartFromLocalDate(date)))].sort();
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const week of weeks) {
    run = previous && daysBetweenLocalDates(previous, week) === 7 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = week;
  }
  return best;
}

export function selectHabitGoal(
  goal: HabitGoal,
  entries: GoalEntryRow[],
  asOf: AsOf,
): HabitStats {
  const rows = checkInEntries(entries);
  const dates = uniqueDates(rows);
  const dateSet = new Set(dates);
  const cadence: "daily" | "weekly" =
    goal.cadence === "weekly" ? "weekly" : "daily";
  const targetPerPeriod = Math.max(1, Math.round(goal.targetValue ?? 1));

  const currentWeek = weekStartFromLocalDate(asOf.localDate);
  const weekSet = new Set(dates.map((date) => weekStartFromLocalDate(date)));

  let currentStreak = 0;
  if (cadence === "daily") {
    let cursor = asOf.localDate;
    if (!dateSet.has(cursor)) cursor = shiftLocalDate(cursor, -1);
    while (dateSet.has(cursor)) {
      currentStreak += 1;
      cursor = shiftLocalDate(cursor, -1);
    }
  } else {
    let cursor = currentWeek;
    if (!weekSet.has(cursor)) cursor = shiftLocalDate(cursor, -7);
    while (weekSet.has(cursor)) {
      currentStreak += 1;
      cursor = shiftLocalDate(cursor, -7);
    }
  }

  const thisWeek = dates.filter(
    (date) =>
      weekStartFromLocalDate(date) === currentWeek &&
      date <= asOf.localDate,
  ).length;
  const thisMonth = dates.filter(
    (date) => date.startsWith(asOf.localDate.slice(0, 7)) && date <= asOf.localDate,
  ).length;
  const today = dateSet.has(asOf.localDate);
  const thisPeriod = cadence === "daily" ? (today ? 1 : 0) : thisWeek;

  const series: HabitStats["series"] = [];
  for (let offset = 29; offset >= 0; offset -= 1) {
    const date = shiftLocalDate(asOf.localDate, -offset);
    const dayRows = rows.filter((entry) => entry.occurredOn === date);
    const quantity = dayRows.reduce(
      (sum, entry) => sum + (entry.quantity ?? 0),
      0,
    );
    series.push({
      date,
      checked: dateSet.has(date),
      quantity: dayRows.length > 0 ? quantity : null,
    });
  }

  const lastCheckIn = dates.at(-1) ?? null;
  const latest = rows
    .slice()
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))
    .at(0);

  return {
    goalId: goal.id,
    cadence,
    targetPerPeriod,
    checkIns: dates.length,
    currentStreak,
    bestStreak:
      cadence === "daily" ? dailyBestStreak(dates) : weeklyBestStreak(dates),
    thisPeriod,
    thisWeek,
    thisMonth,
    periodMet: thisPeriod >= targetPerPeriod,
    lastCheckIn,
    daysSinceLastCheckIn: lastCheckIn
      ? daysBetweenLocalDates(lastCheckIn, asOf.localDate)
      : null,
    latestQuantity: latest?.quantity ?? null,
    totalQuantity: rows.reduce((sum, entry) => sum + (entry.quantity ?? 0), 0),
    series,
  };
}
