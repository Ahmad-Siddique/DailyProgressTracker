import type { createClient } from "@/lib/supabase/client";
import { fetchTasks } from "@/features/board/api";
import { applyRecurrenceOnce } from "@/features/board/recurrence";
import {
  selectOverdueTasks,
  selectTodayAgenda,
} from "@/features/board/selectors";
import { fetchGoals } from "@/features/goals/api";
import {
  selectFxRateForMonth,
  selectSafeToSpend,
  type BudgetInput,
} from "@/features/money/selectors";
import { mapFxRateRow, mapLedgerRow } from "@/features/money/rows";
import { ownerClock } from "@/lib/clock";

type BrowserSupabase = ReturnType<typeof createClient>;

function monthLastDay(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 1970, m ?? 1, 0));
  return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(
    2,
    "0",
  )}-${String(last.getUTCDate()).padStart(2, "0")}`;
}

export async function loadTodayData(
  supabase: BrowserSupabase,
  timezone: string,
  reportingCurrency: "PKR" | "USD",
) {
  const clock = ownerClock({ timezone }, new Date());

  // Once per local date; after that the reads start immediately.
  await applyRecurrenceOnce(supabase, timezone, clock.localDate);

  const monthStart = `${clock.monthKey}-01`;
  const monthEnd = monthLastDay(clock.monthKey);

  const [tasks, goals, budgetRows, ledgerRows, rateRows, savingsRows] =
    await Promise.all([
      fetchTasks(supabase),
      fetchGoals(supabase),
      supabase.from("budgets").select("*").eq("month", monthStart),
      supabase
        .from("ledger_entries")
        .select("*")
        .gte("occurred_on", monthStart)
        .lte("occurred_on", monthEnd)
        .is("voided_at", null),
      supabase.from("fx_rates").select("*"),
      supabase
        .from("savings_entries")
        .select("kind")
        .eq("kind", "contribution")
        .gte("occurred_on", monthStart)
        .lte("occurred_on", monthEnd),
    ]);

  const agenda = selectTodayAgenda(tasks, clock.localDate);
  const overdue = selectOverdueTasks(tasks, clock.localDate);
  const goalDeadlines = goals
    .filter((g) => g.archivedAt == null && g.deadlineDate)
    .filter((g) => (g.deadlineDate ?? "") >= clock.localDate)
    .sort((a, b) => (a.deadlineDate ?? "").localeCompare(b.deadlineDate ?? ""));
  const pastDeadlines = goals
    .filter((g) => g.archivedAt == null && g.deadlineDate)
    .filter((g) => (g.deadlineDate ?? "") < clock.localDate);

  const budgets: BudgetInput[] = (budgetRows.data ?? []).map((row) => {
    const b = row as Record<string, unknown>;
    return {
      id: String(b.id),
      categoryId: String(b.category_id),
      categoryName: "",
      month: String(b.month).slice(0, 7),
      currency: b.currency as "PKR" | "USD",
      amountMinor: BigInt(String(b.amount_minor)),
    };
  });
  const ledger = (ledgerRows.data ?? []).map((row) =>
    mapLedgerRow(row as Record<string, unknown>),
  );
  const rates = (rateRows.data ?? []).map((row) =>
    mapFxRateRow(row as Record<string, unknown>),
  );

  const safe = selectSafeToSpend({
    entries: ledger,
    budgets,
    month: clock.monthKey,
    today: clock.localDate,
    rate: selectFxRateForMonth(rates, clock.monthKey),
    reportingCurrency,
  });

  const todaysTasks = tasks.filter((t) => t.localDate === clock.localDate);
  const counts = {
    total: todaysTasks.length,
    done: todaysTasks.filter((t) => t.status === "done").length,
    mandatoryTotal: todaysTasks.filter((t) => t.mandatory).length,
    mandatoryDone: todaysTasks.filter((t) => t.mandatory && t.status === "done")
      .length,
  };

  return {
    today: clock.localDate,
    agenda,
    overdue,
    goalDeadlines,
    pastDeadlines,
    pulse: {
      counts,
      safe,
      savingsCount: savingsRows.data?.length ?? 0,
    },
  };
}
