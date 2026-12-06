import {
  daysBetweenLocalDates,
  shiftLocalDate,
  weekStartFromLocalDate,
} from "@/lib/clock";
import { formatMinor, type Currency } from "@/features/money/selectors";
import type { GoalCadence, GoalEntryRow } from "./types";

export type MoneyGoal = {
  id: string;
  title: string;
  currency: Currency;
  targetMinor: bigint;
  openingMinor: bigint;
  cadence: GoalCadence | null;
  deadlineDate: string | null;
  startDate: string | null;
};

export type MoneyGoalState =
  | "complete"
  | "overdue"
  | "behind"
  | "on_track"
  | "no_deadline"
  | "not_started";

export type MoneySeriesPoint = {
  month: string;
  amountMinor: bigint;
  cumulativeMinor: bigint;
};

export type MoneyGoalStats = {
  goalId: string;
  currency: Currency;
  targetMinor: bigint;
  openingMinor: bigint;
  savedMinor: bigint;
  remainingMinor: bigint;
  percent: number;
  state: MoneyGoalState;
  daysLeft: number | null;
  requiredPerDayMinor: bigint | null;
  requiredPerWeekMinor: bigint | null;
  requiredPerMonthMinor: bigint | null;
  cadenceAmountMinor: bigint | null;
  expectedMinor: bigint | null;
  averageMonthlyMinor: bigint | null;
  projectedMonth: string | null;
  streakMonths: number;
  lastContributionOn: string | null;
  daysSinceLastContribution: number | null;
  contributedThisMonthMinor: bigint;
  contributedThisWeekMinor: bigint;
  contributionCount: number;
  series: MoneySeriesPoint[];
};

type AsOf = { localDate: string };

function monthKey(date: string): string {
  return date.slice(0, 7);
}

function addMonths(key: string, count: number): string {
  const [year, month] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1 + count, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthEnd(key: string): string {
  return `${key}-31`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function ceilDiv(total: bigint, parts: number): bigint | null {
  if (parts <= 0) return null;
  const divisor = BigInt(parts);
  const base = total / divisor;
  return total % divisor === 0n ? base : base + 1n;
}

function moneyEntries(entries: GoalEntryRow[]): GoalEntryRow[] {
  return entries.filter(
    (entry) =>
      (entry.kind === "contribution" || entry.kind === "withdrawal") &&
      entry.amountMinor != null,
  );
}

/** Saved minor, contributions minus withdrawals, with the opening amount. */
export function selectMoneySavedMinor(
  goal: Pick<MoneyGoal, "openingMinor">,
  entries: GoalEntryRow[],
): bigint {
  let saved = goal.openingMinor;
  for (const entry of entries) {
    if (entry.amountMinor == null) continue;
    if (entry.kind === "contribution") saved += entry.amountMinor;
    else if (entry.kind === "withdrawal") saved -= entry.amountMinor;
  }
  return saved < 0n ? 0n : saved;
}

export function selectMoneyGoal(
  goal: MoneyGoal,
  entries: GoalEntryRow[],
  asOf: AsOf,
): MoneyGoalStats {
  const rows = moneyEntries(entries);
  const savedMinor = selectMoneySavedMinor(goal, rows);
  const targetMinor = goal.targetMinor > 0n ? goal.targetMinor : 1n;
  const remainingMinor = goal.targetMinor > savedMinor ? goal.targetMinor - savedMinor : 0n;
  const percent = clamp(
    Math.round((Number(savedMinor) / Number(targetMinor)) * 100),
    0,
    100,
  );

  const daysLeft = goal.deadlineDate
    ? daysBetweenLocalDates(asOf.localDate, goal.deadlineDate)
    : null;
  const activeDays = daysLeft != null && daysLeft >= 0 ? Math.max(daysLeft, 1) : null;

  const requiredPerDayMinor =
    remainingMinor > 0n && activeDays != null
      ? ceilDiv(remainingMinor, activeDays)
      : null;
  const requiredPerWeekMinor =
    remainingMinor > 0n && activeDays != null
      ? ceilDiv(remainingMinor * 7n, activeDays)
      : null;
  const requiredPerMonthMinor =
    remainingMinor > 0n && activeDays != null
      ? ceilDiv(remainingMinor * 30n, activeDays)
      : null;

  const cadenceAmountMinor =
    goal.cadence === "daily"
      ? requiredPerDayMinor
      : goal.cadence === "weekly"
        ? requiredPerWeekMinor
        : goal.cadence === "monthly"
          ? requiredPerMonthMinor
          : null;

  const firstContribution = rows
    .filter((entry) => entry.kind === "contribution")
    .map((entry) => entry.occurredOn)
    .sort()[0];
  const planStart = goal.startDate ?? firstContribution ?? null;
  const planDays =
    planStart && goal.deadlineDate
      ? daysBetweenLocalDates(planStart, goal.deadlineDate)
      : null;
  const elapsed =
    planStart && planDays != null && planDays > 0
      ? clamp(daysBetweenLocalDates(planStart, asOf.localDate), 0, planDays)
      : null;
  const expectedMinor =
    elapsed != null && planDays != null && planDays > 0
      ? (goal.targetMinor * BigInt(elapsed)) / BigInt(planDays)
      : null;

  let state: MoneyGoalState;
  if (savedMinor >= goal.targetMinor) state = "complete";
  else if (daysLeft != null && daysLeft < 0) state = "overdue";
  else if (savedMinor === 0n) state = "not_started";
  else if (expectedMinor == null) state = "no_deadline";
  else state = savedMinor >= expectedMinor ? "on_track" : "behind";

  const byMonth = new Map<string, bigint>();
  for (const entry of rows) {
    if (entry.kind !== "contribution" || entry.amountMinor == null) continue;
    const key = monthKey(entry.occurredOn);
    byMonth.set(key, (byMonth.get(key) ?? 0n) + entry.amountMinor);
  }

  const currentMonth = asOf.localDate.slice(0, 7);
  const firstMonth =
    (firstContribution ? monthKey(firstContribution) : null) ??
    (goal.startDate ? monthKey(goal.startDate) : null);
  const monthsTracked = firstMonth
    ? Math.max(
        1,
        Math.round(
          (daysBetweenLocalDates(`${firstMonth}-01`, `${currentMonth}-01`) + 1) /
            30.44,
        ),
      )
    : 0;
  const contributedTotal = rows
    .filter((entry) => entry.kind === "contribution" && entry.amountMinor != null)
    .reduce((sum, entry) => sum + (entry.amountMinor ?? 0n), 0n);
  const averageMonthlyMinor =
    monthsTracked > 0 && contributedTotal > 0n
      ? contributedTotal / BigInt(monthsTracked)
      : null;

  let projectedMonth: string | null = null;
  if (remainingMinor === 0n) projectedMonth = currentMonth;
  else if (averageMonthlyMinor != null && averageMonthlyMinor > 0n) {
    const monthsToGo = Math.ceil(
      Number(remainingMinor) / Number(averageMonthlyMinor),
    );
    projectedMonth = addMonths(currentMonth, Math.max(0, monthsToGo));
  }

  let streakMonths = 0;
  let cursor = byMonth.get(currentMonth) ? currentMonth : addMonths(currentMonth, -1);
  for (let index = 0; index < 120; index += 1) {
    if ((byMonth.get(cursor) ?? 0n) <= 0n) break;
    streakMonths += 1;
    cursor = addMonths(cursor, -1);
  }

  const series: MoneySeriesPoint[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const key = addMonths(currentMonth, -offset);
    const amountMinor = byMonth.get(key) ?? 0n;
    const cumulativeMinor = rows
      .filter(
        (entry) =>
          entry.kind === "contribution" &&
          entry.amountMinor != null &&
          entry.occurredOn <= monthEnd(key),
      )
      .reduce((sum, entry) => sum + (entry.amountMinor ?? 0n), goal.openingMinor);
    series.push({ month: key, amountMinor, cumulativeMinor });
  }

  const contributions = rows.filter(
    (entry) => entry.kind === "contribution" && entry.amountMinor != null,
  );
  const lastContributionOn =
    contributions.map((entry) => entry.occurredOn).sort().at(-1) ?? null;
  const weekStart = weekStartFromLocalDate(asOf.localDate);
  const contributedThisMonthMinor = contributions
    .filter((entry) => entry.occurredOn.startsWith(currentMonth))
    .reduce((sum, entry) => sum + (entry.amountMinor ?? 0n), 0n);
  const contributedThisWeekMinor = contributions
    .filter(
      (entry) =>
        entry.occurredOn >= weekStart && entry.occurredOn <= asOf.localDate,
    )
    .reduce((sum, entry) => sum + (entry.amountMinor ?? 0n), 0n);

  return {
    goalId: goal.id,
    currency: goal.currency,
    targetMinor: goal.targetMinor,
    openingMinor: goal.openingMinor,
    savedMinor,
    remainingMinor,
    percent,
    state,
    daysLeft,
    requiredPerDayMinor,
    requiredPerWeekMinor,
    requiredPerMonthMinor,
    cadenceAmountMinor,
    expectedMinor,
    averageMonthlyMinor,
    projectedMonth,
    streakMonths,
    lastContributionOn,
    daysSinceLastContribution: lastContributionOn
      ? daysBetweenLocalDates(lastContributionOn, asOf.localDate)
      : null,
    contributedThisMonthMinor,
    contributedThisWeekMinor,
    contributionCount: contributions.length,
    series,
  };
}

export function moneyStateLabel(state: MoneyGoalState): string {
  switch (state) {
    case "complete":
      return "Funded";
    case "overdue":
      return "Overdue";
    case "behind":
      return "Behind";
    case "on_track":
      return "On track";
    case "not_started":
      return "Not started";
    default:
      return "No deadline";
  }
}

export function moneyStateClass(state: MoneyGoalState): string {
  if (state === "complete" || state === "on_track") {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300";
  }
  if (state === "behind" || state === "overdue") {
    return "border-destructive/40 bg-destructive/10 text-destructive";
  }
  return "border-border/80 bg-muted/70 text-muted-foreground";
}

export function formatMoneyAmount(amount: bigint, currency: Currency): string {
  return formatMinor(amount, currency);
}

/** Next date a contribution would keep the current cadence on track. */
export function nextContributionDate(
  goal: Pick<MoneyGoal, "cadence">,
  asOf: AsOf,
): string | null {
  if (goal.cadence === "daily") return shiftLocalDate(asOf.localDate, 1);
  if (goal.cadence === "weekly") {
    return shiftLocalDate(weekStartFromLocalDate(asOf.localDate), 7);
  }
  if (goal.cadence === "monthly") return `${addMonths(asOf.localDate.slice(0, 7), 1)}-01`;
  return null;
}
