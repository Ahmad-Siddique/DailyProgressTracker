"use client";

import Link from "next/link";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import {
  createGoal,
  createGoalEntry,
  fetchGoalsOverview,
  moveGoalPosition,
  updateGoalItemStatus,
  type CreateGoalInput,
} from "@/features/goals/api";
import {
  filterGoalRows,
  selectGoalsDashboard,
  sortGoalRows,
  type GoalAttentionRow,
  type GoalDashboardRow,
  type GoalFilter,
  type GoalSort,
} from "@/features/goals/analytics";
import {
  GoalArchivedBadge,
  GoalItemStatusBadge,
  GoalProgressStatusBadge,
} from "@/features/goals/goal-status-badges";
import { GoalProgressBar, GoalStatusBar } from "@/features/goals/goal-progress-bar";
import { GoalKpi } from "@/features/goals/goal-kpi";
import { GoalTypeBadge } from "@/features/goals/goal-type-badge";
import { GoalFormDialog } from "@/features/goals/goal-form-dialog";
import { BoardChat } from "@/features/board/board-chat";
import {
  GOAL_TYPE_META,
  GOAL_TYPE_ORDER,
  parseMajorToMinor,
  type GoalFormValues,
  type GoalType,
} from "@/features/goals/types";
import {
  formatMoneyAmount,
  moneyStateClass,
  moneyStateLabel,
} from "@/features/goals/money";
import { formatMinor } from "@/features/money/selectors";
import { positionBetween } from "@/features/board/position";
import { ownerClock } from "@/lib/clock";
import { useProfileQuery } from "@/features/profile/profile-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  EmptyState,
  LoadingPulse,
  PageHeader,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import { cn } from "@/lib/utils";

const FILTERS: Array<{ id: GoalFilter; label: string }> = [
  { id: "at_risk", label: "At risk" },
  { id: "due_soon", label: "Due soon" },
  { id: "empty", label: "Empty" },
  { id: "complete", label: "Complete" },
];

const SORTS: Array<{ id: GoalSort; label: string }> = [
  { id: "order", label: "Manual order" },
  { id: "deadline", label: "Deadline" },
  { id: "progress", label: "Progress" },
  { id: "activity", label: "Last activity" },
];

const REASON_LABEL: Record<GoalAttentionRow["reason"], string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  money_behind: "Money behind",
  habit_gap: "Habit gap",
  stalled: "Stalled",
};

const REASON_CLASS: Record<GoalAttentionRow["reason"], string> = {
  overdue: "border-destructive/40 bg-destructive/10 text-destructive",
  due_soon: "border-primary/40 bg-primary/10 text-foreground",
  money_behind: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  habit_gap: "border-violet-500/40 bg-violet-500/10 text-violet-800 dark:text-violet-300",
  stalled: "border-border/80 bg-muted/70 text-muted-foreground",
};

function formatDeadline(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function deadlineLabel(row: GoalDashboardRow): string | null {
  const { state, daysLeft } = row.deadline;
  if (state === "none" || daysLeft == null) return null;
  if (state === "overdue") return `${Math.abs(daysLeft)}d overdue`;
  if (daysLeft === 0) return "due today";
  if (daysLeft <= 7) return `${daysLeft}d left`;
  return `Due ${formatDeadline(row.goal.deadlineDate as string)} · ${daysLeft}d`;
}

function weekdayLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
}

function moneyTotalsLabel(parts: { PKR: bigint; USD: bigint }): string {
  const values: string[] = [];
  if (parts.PKR > 0n) values.push(formatMinor(parts.PKR, "PKR"));
  if (parts.USD > 0n) values.push(formatMinor(parts.USD, "USD"));
  return values.length > 0 ? values.join(" · ") : "—";
}

function formToInput(values: GoalFormValues): CreateGoalInput {
  const isMoney = values.goalType === "money";
  const target = isMoney ? parseMajorToMinor(values.targetMajor) : null;
  const opening = isMoney
    ? parseMajorToMinor(values.openingMajor || "0") ?? 0n
    : 0n;
  return {
    title: values.title,
    notes: values.notes,
    deadlineDate: values.deadlineDate || null,
    goalType: values.goalType,
    categoryLabel: values.categoryLabel || null,
    currency: isMoney ? values.currency : null,
    targetMinor: target,
    openingMinor: opening,
    cadence: values.cadence || null,
    startDate: values.startDate || null,
    targetValue: values.targetValue.trim() ? Number(values.targetValue) : null,
    unit: values.unit || null,
    priority: values.priority || null,
    customFields: values.customFields,
  };
}

function DoneToggle({
  label,
  checked,
  busy,
  onToggle,
}: {
  label: string;
  checked: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={busy}
      onClick={onToggle}
      className={cn(
        "db-tap flex shrink-0 items-center justify-center rounded",
        busy && "opacity-50",
      )}
    >
      <span
        className={cn(
          "flex h-5 w-5 items-center justify-center rounded border text-[11px] transition-colors",
          checked
            ? "border-emerald-600 bg-emerald-600 text-white"
            : "border-border bg-background hover:border-primary/50",
        )}
      >
        {checked ? "✓" : ""}
      </span>
    </button>
  );
}

function MoveButtons({
  row,
  canMoveUp,
  canMoveDown,
  moving,
  onMove,
}: {
  row: GoalDashboardRow;
  canMoveUp: boolean;
  canMoveDown: boolean;
  moving: boolean;
  onMove: (direction: "up" | "down") => void;
}) {
  return (
    <div className="flex gap-1" role="group" aria-label={`Reorder ${row.goal.title}`}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!canMoveUp || moving}
        aria-label={`Move ${row.goal.title} up`}
        onClick={() => onMove("up")}
      >
        ↑
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!canMoveDown || moving}
        aria-label={`Move ${row.goal.title} down`}
        onClick={() => onMove("down")}
      >
        ↓
      </Button>
    </div>
  );
}

function ChecklistCard({
  row,
  versionById,
  pendingItemId,
  reorderEnabled,
  canMoveUp,
  canMoveDown,
  moving,
  onDone,
  onMove,
}: {
  row: GoalDashboardRow;
  versionById: Map<string, number>;
  pendingItemId: string | null;
  reorderEnabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  moving: boolean;
  onDone: (itemId: string, version: number, goalId: string) => void;
  onMove: (direction: "up" | "down") => void;
}) {
  const active = row.goal.archivedAt == null;
  const nextUp = row.nextUp;
  const nextVersion = nextUp ? versionById.get(nextUp.id) : undefined;
  const due = deadlineLabel(row);
  const pace = row.pace;

  return (
    <SurfaceCard
      className={cn("flex h-full flex-col", active && row.atRisk && "border-destructive/25")}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/goals/${row.goal.id}`} className="truncate font-medium hover:underline">
              {row.goal.title}
            </Link>
            <GoalTypeBadge type={row.type} />
            <GoalProgressStatusBadge status={row.progressStatus} />
            {!active ? <GoalArchivedBadge /> : null}
            {row.goal.goalType === "custom" && row.goal.categoryLabel ? (
              <span className="text-xs text-muted-foreground">{row.goal.categoryLabel}</span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.headline}
            {due ? ` · ${due}` : ""}
          </p>
        </div>
        <p className="font-display shrink-0 text-2xl font-semibold tracking-tight">
          {row.percent == null ? "—" : `${row.percent}%`}
        </p>
      </div>

      <GoalProgressBar className="mt-3" percent={row.percent ?? 0} />
      <GoalStatusBar className="mt-1.5" counts={row.counts} />
      <p className="mt-2 text-xs text-muted-foreground">{row.itemSummary}</p>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {row.taskStats.total > 0 ? (
          <span>
            {row.taskStats.open} open {row.taskStats.open === 1 ? "task" : "tasks"}
            {row.taskStats.overdue > 0 ? ` · ${row.taskStats.overdue} overdue` : ""}
          </span>
        ) : null}
        {row.activity.doneThisWeek > 0 ? (
          <span>{row.activity.doneThisWeek} done this week</span>
        ) : null}
        {row.stalledCount > 0 ? (
          <span className="text-destructive">{row.stalledCount} stalled</span>
        ) : null}
        {row.taskStats.doneThisWeek > 0 ? (
          <span>{row.taskStats.doneThisWeek} tasks finished</span>
        ) : null}
      </div>

      {nextUp && nextVersion != null && active ? (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 p-2">
          <DoneToggle
            label={`Mark ${nextUp.title} done`}
            checked={false}
            busy={pendingItemId === nextUp.id}
            onToggle={() => onDone(nextUp.id, nextVersion, row.goal.id)}
          />
          <span className="min-w-0 flex-1 truncate text-sm">{nextUp.title}</span>
          <GoalItemStatusBadge status={nextUp.status} />
        </div>
      ) : row.progress.state === "empty" ? (
        <p className="mt-3 rounded-lg border border-dashed border-border/80 p-2 text-xs text-muted-foreground">
          No checklist items yet — open it to add the first one.
        </p>
      ) : null}

      {pace.state === "pace" && pace.requiredPerWeek != null ? (
        <p
          className={cn(
            "mt-2 text-xs",
            pace.status === "behind" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {pace.requiredPerWeek} items/week needed ·{" "}
          {pace.status === "behind" ? "behind" : "on track"}
        </p>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <Link
          href={`/goals/${row.goal.id}`}
          className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Open goal →
        </Link>
        {active && reorderEnabled ? (
          <MoveButtons
            row={row}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            moving={moving}
            onMove={onMove}
          />
        ) : null}
      </div>
    </SurfaceCard>
  );
}

function MoneyCard({
  row,
  today,
  pending,
  onContribute,
}: {
  row: GoalDashboardRow;
  today: string;
  pending: boolean;
  onContribute: (
    goalId: string,
    amountMinor: bigint,
    occurredOn: string,
  ) => Promise<boolean>;
}) {
  const money = row.money;
  const active = row.goal.archivedAt == null;
  const [amount, setAmount] = React.useState("");
  const [date, setDate] = React.useState(today);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setDate(today);
  }, [today]);

  if (!money) return null;

  const suggested =
    money.cadenceAmountMinor != null
      ? (Number(money.cadenceAmountMinor) / 100).toFixed(2)
      : "";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = parseMajorToMinor(amount);
    if (parsed == null || parsed <= 0n) {
      setError("Enter an amount greater than zero.");
      return;
    }
    setBusy(true);
    const ok = await onContribute(row.goal.id, parsed, date || today);
    setBusy(false);
    if (ok) setAmount("");
  }

  return (
    <SurfaceCard className={cn("flex h-full flex-col", active && row.atRisk && "border-destructive/25")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/goals/${row.goal.id}`} className="truncate font-medium hover:underline">
              {row.goal.title}
            </Link>
            <GoalTypeBadge type="money" />
            {!active ? <GoalArchivedBadge /> : null}
            <span
              className={cn(
                "inline-flex shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium",
                moneyStateClass(money.state),
              )}
            >
              {moneyStateLabel(money.state)}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {money.contributionCount} contribution{money.contributionCount === 1 ? "" : "s"}
            {money.lastContributionOn ? ` · last ${money.lastContributionOn}` : ""}
          </p>
        </div>
        <p className="font-display shrink-0 text-2xl font-semibold tracking-tight">
          {money.percent}%
        </p>
      </div>

      <GoalProgressBar className="mt-3" percent={money.percent} />
      <p className="mt-2 text-sm font-medium">{row.headline}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {money.remainingMinor === 0n
          ? "Target reached."
          : `${formatMoneyAmount(money.remainingMinor, money.currency)} remaining`}
        {money.daysLeft != null
          ? money.daysLeft < 0
            ? ` · ${Math.abs(money.daysLeft)}d overdue`
            : ` · ${money.daysLeft}d left`
          : ""}
      </p>

      {row.progress.state === "ratio" ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Sub-goals: {row.progress.done} of {row.progress.active} done
        </p>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-muted/40 p-2">
          <p className="text-muted-foreground">Saved</p>
          <p className="font-medium">{formatMoneyAmount(money.savedMinor, money.currency)}</p>
        </div>
        <div className="rounded-lg bg-muted/40 p-2">
          <p className="text-muted-foreground">
            {money.cadenceAmountMinor != null ? "Needed" : "Target"}
          </p>
          <p className="font-medium">
            {money.cadenceAmountMinor != null
              ? `${formatMoneyAmount(money.cadenceAmountMinor, money.currency)}/${row.goal.cadence ?? "period"}`
              : formatMoneyAmount(money.targetMinor, money.currency)}
          </p>
        </div>
        <div className="rounded-lg bg-muted/40 p-2">
          <p className="text-muted-foreground">This month</p>
          <p className="font-medium">
            {formatMoneyAmount(money.contributedThisMonthMinor, money.currency)}
          </p>
        </div>
        <div className="rounded-lg bg-muted/40 p-2">
          <p className="text-muted-foreground">Projected</p>
          <p className="font-medium">
            {money.projectedMonth ?? (money.averageMonthlyMinor == null ? "—" : "—")}
          </p>
        </div>
      </div>

      {active ? (
        <form className="mt-3 space-y-2" onSubmit={(event) => void submit(event)}>
          <div className="flex gap-2">
            <Input
              aria-label={`Contribution amount for ${row.goal.title}`}
              inputMode="decimal"
              placeholder={suggested ? `Suggested ${suggested}` : "Amount"}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="h-9"
            />
            <Input
              aria-label={`Contribution date for ${row.goal.title}`}
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="h-9 w-[9.5rem]"
            />
            <Button type="submit" size="sm" className="h-9" disabled={busy || pending}>
              {busy ? "…" : "Add"}
            </Button>
          </div>
          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}

      <div className="mt-auto pt-3">
        <Link
          href={`/goals/${row.goal.id}`}
          className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Open money goal →
        </Link>
      </div>
    </SurfaceCard>
  );
}

function HabitCard({
  row,
  today,
  pending,
  onCheckIn,
}: {
  row: GoalDashboardRow;
  today: string;
  pending: boolean;
  onCheckIn: (goalId: string) => Promise<boolean>;
}) {
  const habit = row.habit;
  const active = row.goal.archivedAt == null;
  const [busy, setBusy] = React.useState(false);
  if (!habit) return null;
  const checkedToday = habit.series.some((day) => day.date === today && day.checked);

  async function checkIn() {
    setBusy(true);
    await onCheckIn(row.goal.id);
    setBusy(false);
  }

  return (
    <SurfaceCard className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/goals/${row.goal.id}`} className="truncate font-medium hover:underline">
              {row.goal.title}
            </Link>
            <GoalTypeBadge type="habit" />
            {!active ? <GoalArchivedBadge /> : null}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {habit.targetPerPeriod}× per {habit.cadence === "weekly" ? "week" : "day"} ·{" "}
            {habit.checkIns} total
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-2xl font-semibold tracking-tight">
            {habit.currentStreak}
          </p>
          <p className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">streak</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 font-medium",
            habit.periodMet
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
              : "border-border/80 bg-muted/70 text-muted-foreground",
          )}
        >
          {habit.thisPeriod} of {habit.targetPerPeriod} {habit.cadence === "weekly" ? "this week" : "today"}
        </span>
        <span className="text-muted-foreground">best {habit.bestStreak}</span>
        <span className="text-muted-foreground">{habit.thisMonth} this month</span>
      </div>

      {row.progress.state === "ratio" ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Sub-goals: {row.progress.done} of {row.progress.active} done
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-1" aria-hidden>
        {habit.series.map((day) => (
          <span
            key={day.date}
            title={`${day.date}: ${day.checked ? "checked in" : "no check-in"}`}
            className={cn(
              "h-3 w-3 rounded-sm",
              day.checked ? "bg-primary/80" : "bg-muted",
              day.date === today && "ring-1 ring-primary/60",
            )}
          />
        ))}
      </div>

      {active ? (
        <Button
          type="button"
          size="sm"
          className="mt-3 self-start"
          variant={checkedToday ? "outline" : "default"}
          disabled={busy || pending || checkedToday}
          onClick={() => void checkIn()}
        >
          {checkedToday ? "Checked in today" : busy ? "Saving…" : "Check in today"}
        </Button>
      ) : null}

      <div className="mt-auto pt-3">
        <Link
          href={`/goals/${row.goal.id}`}
          className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Open habit →
        </Link>
      </div>
    </SurfaceCard>
  );
}

export function GoalsView() {
  const queryClient = useQueryClient();
  const [segment, setSegment] = React.useState<"active" | "history">("active");
  const [search, setSearch] = React.useState("");
  const [filters, setFilters] = React.useState<GoalFilter[]>([]);
  const [sort, setSort] = React.useState<GoalSort>("order");
  const [typeFilter, setTypeFilter] = React.useState<GoalType | "all">("all");
  const [formOpen, setFormOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState<string | null>(null);
  const [pendingItemId, setPendingItemId] = React.useState<string | null>(null);
  const [pendingEntryGoalId, setPendingEntryGoalId] = React.useState<string | null>(null);
  const [movingGoalId, setMovingGoalId] = React.useState<string | null>(null);

  const profileQuery = useProfileQuery();
  const timezone = profileQuery.data?.timezone ?? "Asia/Karachi";

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["goals-overview", timezone],
    queryFn: async () => {
      const supabase = createClient();
      const overview = await fetchGoalsOverview(supabase);
      const clock = ownerClock({ timezone }, new Date());
      const dashboard = selectGoalsDashboard({
        goals: overview.goals,
        items: overview.items,
        tasks: overview.tasks,
        entries: overview.entries,
        asOf: { localDate: clock.localDate, timezone },
      });
      return { overview, dashboard, timezone, today: clock.localDate };
    },
  });

  const versionById = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const item of data?.overview.items ?? []) map.set(item.id, item.version);
    return map;
  }, [data?.overview.items]);

  const rows = data?.dashboard.rows ?? [];
  const segmentRows = rows.filter((row) =>
    segment === "active" ? row.goal.archivedAt == null : row.goal.archivedAt != null,
  );
  const orderedByPosition = [...segmentRows].sort((a, b) =>
    a.goal.position.localeCompare(b.goal.position),
  );
  const visible = sortGoalRows(
    filterGoalRows(segmentRows, {
      query: search,
      filters,
      types: typeFilter === "all" ? [] : [typeFilter],
    }),
    sort,
  );
  const reorderEnabled =
    sort === "order" &&
    search.trim() === "" &&
    filters.length === 0 &&
    segment === "active";
  const groups = GOAL_TYPE_ORDER.map((type) => ({
    type,
    rows: visible.filter((row) => row.type === type),
  })).filter((group) => group.rows.length > 0);

  const totals = data?.dashboard.totals;
  const activity = data?.dashboard.activity;
  const taskTotals = data?.dashboard.taskTotals;
  const attention = data?.dashboard.attention ?? [];
  const maxDay = Math.max(1, ...(activity?.series ?? []).map((day) => day.done));
  const delta = (activity?.doneLast7 ?? 0) - (activity?.donePrev7 ?? 0);
  const deltaText =
    activity == null
      ? ""
      : delta === 0
        ? "level with previous 7 days"
        : `${delta > 0 ? "+" : "−"}${Math.abs(delta)} vs previous 7 days`;

  async function markDone(itemId: string, version: number, goalId: string) {
    if (pendingItemId) return;
    setPendingItemId(itemId);
    setStatus(null);
    const supabase = createClient();
    const result = await updateGoalItemStatus(supabase, { id: itemId, version }, "done");
    setPendingItemId(null);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
    await queryClient.invalidateQueries({ queryKey: ["goal-detail", goalId] });
  }

  async function onMoveGoal(row: GoalDashboardRow, direction: "up" | "down") {
    if (movingGoalId) return;
    const index = orderedByPosition.findIndex((entry) => entry.goal.id === row.goal.id);
    if (index < 0) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= orderedByPosition.length) return;
    const before =
      direction === "up"
        ? (orderedByPosition[index - 2]?.goal.position ?? null)
        : orderedByPosition[target]!.goal.position;
    const after =
      direction === "up"
        ? orderedByPosition[target]!.goal.position
        : (orderedByPosition[index + 2]?.goal.position ?? null);
    const position = positionBetween(
      before,
      after,
      orderedByPosition.map((entry) => entry.goal.position),
    );
    setMovingGoalId(row.goal.id);
    setStatus(null);
    const supabase = createClient();
    const result = await moveGoalPosition(
      supabase,
      { id: row.goal.id, version: row.goal.version },
      position,
    );
    setMovingGoalId(null);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
  }

  async function onCreate(values: GoalFormValues) {
    if (saving) return;
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    const result = await createGoal(supabase, formToInput(values));
    setSaving(false);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    setFormOpen(false);
    await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
  }

  async function contribute(
    goalId: string,
    amountMinor: bigint,
    occurredOn: string,
  ): Promise<boolean> {
    if (pendingEntryGoalId) return false;
    setPendingEntryGoalId(goalId);
    setStatus(null);
    const supabase = createClient();
    const result = await createGoalEntry(supabase, {
      goalId,
      kind: "contribution",
      amountMinor,
      occurredOn,
    });
    setPendingEntryGoalId(null);
    if (!result.ok) {
      setStatus(result.error);
      return false;
    }
    await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
    await queryClient.invalidateQueries({ queryKey: ["goal-detail", goalId] });
    return true;
  }

  async function checkIn(goalId: string): Promise<boolean> {
    if (!data) return false;
    if (pendingEntryGoalId) return false;
    setPendingEntryGoalId(goalId);
    setStatus(null);
    const supabase = createClient();
    const result = await createGoalEntry(supabase, {
      goalId,
      kind: "check_in",
      occurredOn: data.today,
    });
    setPendingEntryGoalId(null);
    if (!result.ok) {
      setStatus(result.error);
      return false;
    }
    await queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
    await queryClient.invalidateQueries({ queryKey: ["goal-detail", goalId] });
    return true;
  }

  function toggleFilter(filter: GoalFilter) {
    setFilters((current) =>
      current.includes(filter)
        ? current.filter((entry) => entry !== filter)
        : [...current, filter],
    );
  }

  if (isPending) {
    return (
      <section aria-labelledby="goals-heading">
        <PageHeader title="Goals" />
        <LoadingPulse label="Loading goals" />
      </section>
    );
  }

  if (error || !data) {
    return (
      <section aria-labelledby="goals-heading">
        <PageHeader title="Goals" />
        <p className="text-destructive" role="alert">
          Could not load goals.
        </p>
        <Button type="button" className="mt-2" onClick={() => void refetch()}>
          Retry
        </Button>
      </section>
    );
  }

  return (
    <section aria-labelledby="goals-heading">
      <PageHeader
        title="Goals"
        description={
          totals
            ? `${totals.activeGoals} active across ${GOAL_TYPE_ORDER.filter((type) => (totals.byType[type] ?? 0) > 0).length || 0} types`
            : "Your goals, grouped by what they track."
        }
        action={
          <Button type="button" onClick={() => setFormOpen(true)}>
            New goal
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <GoalKpi
          label="Active goals"
          value={totals?.activeGoals ?? 0}
          note={`${totals?.archivedGoals ?? 0} archived`}
        />
        <GoalKpi
          label="Checklist progress"
          value={totals && totals.items > 0 ? `${totals.percent}%` : "Empty"}
          note={
            totals && totals.items > 0
              ? `${totals.done} of ${totals.items} items`
              : "Add a project or learning goal"
          }
          percent={totals?.items ? totals.percent : undefined}
        />
        <GoalKpi
          label="Money saved"
          value={moneyTotalsLabel(
            totals?.moneySavedByCurrency ?? { PKR: 0n, USD: 0n },
          )}
          note={
            totals && totals.moneyGoals > 0
              ? `of ${moneyTotalsLabel(totals.moneyTargetByCurrency)}`
              : "No money goals"
          }
          tone={(totals?.moneyGoals ?? 0) > 0 ? "good" : "default"}
        />
        <GoalKpi
          label="Check-ins"
          value={totals?.habitCheckInsThisWeek ?? 0}
          note="this week across habits"
        />
        <GoalKpi
          label="At risk"
          value={totals?.atRiskGoals ?? 0}
          note={`${taskTotals?.open ?? 0} open linked tasks`}
          tone={(totals?.atRiskGoals ?? 0) > 0 ? "warn" : "good"}
        />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <PageSection title="Momentum">
          <SurfaceCard>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-medium">Checklist moves to done, last 7 days</p>
              <p className="text-xs text-muted-foreground">{deltaText}</p>
            </div>
            <div className="mt-3 flex h-20 items-end gap-1.5" aria-hidden>
              {(activity?.series ?? []).map((day) => (
                <div
                  key={day.date}
                  className="flex min-w-0 flex-1 flex-col items-center gap-1"
                  title={`${day.done} on ${day.date}`}
                >
                  <div
                    className={cn(
                      "w-full rounded-t transition-[height] duration-500",
                      day.done > 0 ? "bg-primary/75" : "bg-muted",
                    )}
                    style={{
                      height: `${Math.max(4, Math.round((day.done / maxDay) * 56))}px`,
                    }}
                  />
                  <span className="text-[0.6rem] text-muted-foreground">
                    {weekdayLabel(day.date)}
                  </span>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </PageSection>

        <PageSection title="Needs attention">
          <SurfaceCard className="space-y-2">
            {attention.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing urgent. Keep the streak going.
              </p>
            ) : (
              attention.map((entry, index) => (
                <Link
                  key={`${entry.goalId}-${entry.reason}-${entry.itemId ?? index}`}
                  href={`/goals/${entry.goalId}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-muted/40"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{entry.goalTitle}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {entry.itemTitle ?? entry.detail}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[0.65rem] font-medium",
                      REASON_CLASS[entry.reason],
                    )}
                  >
                    {REASON_LABEL[entry.reason]}
                  </span>
                </Link>
              ))
            )}
          </SurfaceCard>
        </PageSection>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={segment === "active"}
          onClick={() => setSegment("active")}
          className={cn(
            "rounded-full border px-3 py-1.5 text-sm font-medium",
            segment === "active"
              ? "border-primary/50 bg-primary/10"
              : "border-border/70 text-muted-foreground",
          )}
        >
          Active ({totals?.activeGoals ?? 0})
        </button>
        <button
          type="button"
          aria-pressed={segment === "history"}
          onClick={() => setSegment("history")}
          className={cn(
            "rounded-full border px-3 py-1.5 text-sm font-medium",
            segment === "history"
              ? "border-primary/50 bg-primary/10"
              : "border-border/70 text-muted-foreground",
          )}
        >
          History ({totals?.archivedGoals ?? 0})
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Goal type">
        <button
          type="button"
          aria-pressed={typeFilter === "all"}
          onClick={() => setTypeFilter("all")}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-medium",
            typeFilter === "all"
              ? "border-primary/50 bg-primary/10"
              : "border-border/70 text-muted-foreground",
          )}
        >
          All
        </button>
        {GOAL_TYPE_ORDER.map((type) => {
          const meta = GOAL_TYPE_META[type];
          const count = totals?.byType[type] ?? 0;
          return (
            <button
              key={type}
              type="button"
              aria-pressed={typeFilter === type}
              onClick={() => setTypeFilter(type)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                typeFilter === type
                  ? "border-primary/50 bg-primary/10"
                  : "border-border/70 text-muted-foreground",
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)} aria-hidden />
              {meta.label}
              <span className="text-muted-foreground">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <Input
          aria-label="Search goals"
          placeholder="Search title, notes, or category"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          aria-label="Sort goals"
          className="db-input h-11"
          value={sort}
          onChange={(event) => setSort(event.target.value as GoalSort)}
        >
          {SORTS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1.5 sm:justify-end">
          {FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={filters.includes(filter.id)}
              onClick={() => toggleFilter(filter.id)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium",
                filters.includes(filter.id)
                  ? "border-primary/50 bg-primary/10"
                  : "border-border/70 text-muted-foreground",
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {status ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {status}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <EmptyState
          className="mt-6"
          message={
            segment === "history"
              ? "No archived goals."
              : search || filters.length > 0 || typeFilter !== "all"
                ? "No goals match this view."
                : "No goals yet. Create your first project, money goal, or habit."
          }
        />
      ) : (
        <div className="mt-6 space-y-8">
          {groups.map((group) => {
            const meta = GOAL_TYPE_META[group.type];
            return (
              <PageSection key={group.type} title={`${meta.label} (${group.rows.length})`}>
                <div
                  className={cn(
                    "grid gap-3",
                    group.type === "money" || group.type === "habit"
                      ? "md:grid-cols-2 xl:grid-cols-3"
                      : "md:grid-cols-2",
                  )}
                >
                  {group.rows.map((row) => {
                    const index = orderedByPosition.findIndex(
                      (entry) => entry.goal.id === row.goal.id,
                    );
                    const canMoveUp = index > 0;
                    const canMoveDown =
                      index >= 0 && index < orderedByPosition.length - 1;
                    const common = {
                      row,
                      pendingItemId,
                      reorderEnabled,
                      canMoveUp,
                      canMoveDown,
                      moving: movingGoalId === row.goal.id,
                      onDone: markDone,
                      onMove: (direction: "up" | "down") =>
                        void onMoveGoal(row, direction),
                    };
                    if (row.type === "money") {
                      return (
                        <MoneyCard
                          key={row.goal.id}
                          row={row}
                          today={data.today}
                          pending={pendingEntryGoalId === row.goal.id}
                          onContribute={contribute}
                        />
                      );
                    }
                    if (row.type === "habit") {
                      return (
                        <HabitCard
                          key={row.goal.id}
                          row={row}
                          today={data.today}
                          pending={pendingEntryGoalId === row.goal.id}
                          onCheckIn={checkIn}
                        />
                      );
                    }
                    return (
                      <ChecklistCard key={row.goal.id} {...common} versionById={versionById} />
                    );
                  })}
                </div>
              </PageSection>
            );
          })}
        </div>
      )}

      <GoalFormDialog
        open={formOpen}
        mode="create"
        saving={saving}
        error={status}
        onClose={() => {
          if (!saving) setFormOpen(false);
        }}
        onSubmit={(values) => void onCreate(values)}
      />

      <BoardChat
        scope="goals"
        onTasksChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["goals-overview"] });
          void queryClient.invalidateQueries({ queryKey: ["goal-detail"] });
          void queryClient.invalidateQueries({ queryKey: ["tasks"] });
        }}
      />
    </section>
  );
}
