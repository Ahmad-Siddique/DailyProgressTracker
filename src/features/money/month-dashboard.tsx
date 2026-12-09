"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import {
  formatBudgetStatus,
  selectBudgetAlerts,
  selectBudgetStatus,
  selectCategorySpending,
  selectDailyExpense,
  selectFxRateForMonth,
  selectMoneyInsights,
  selectMonthProjection,
  selectMonthlyCashflow,
  selectMonthlyHistory,
} from "./selectors";
import { SpendingHeatmap, SpendingSparkline } from "./spending-charts";
import type { MoneyData } from "./types";

function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleString(
    "en-US",
    { month: "short", year: "numeric", timeZone: "UTC" },
  );
}

function Kpi({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <SurfaceCard className="min-w-0">
      <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 truncate font-display text-xl font-semibold">{value}</p>
      {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
    </SurfaceCard>
  );
}

export function MonthDashboard({
  data,
  month,
  range,
  onRangeChange,
  onAskAi,
  selectedCategoryId,
  onSelectCategory,
}: {
  data: MoneyData;
  month: string;
  range: number;
  onRangeChange: (value: number) => void;
  onAskAi: (question: string, months: number) => void;
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
}) {
  const rate = selectFxRateForMonth(data.rates, month);
  const cashflow = selectMonthlyCashflow(
    data.ledger,
    month,
    data.reportingCurrency,
    rate,
  );
  const spending = selectCategorySpending(
    data.ledger,
    month,
    data.categories,
    rate,
    data.reportingCurrency,
  );
  const daily = selectDailyExpense(
    data.ledger,
    month,
    rate,
    data.reportingCurrency,
  );
  const projection = selectMonthProjection(
    spending,
    cashflow,
    month,
    data.today,
  );
  const monthHistory = selectMonthlyHistory(
    data.ledger,
    month,
    6,
    data.categories,
    data.rates,
    data.reportingCurrency,
  ).months;
  const current = monthHistory[0];
  const earlier = monthHistory.slice(1);
  const budgets = data.budgets
    .filter((b) => b.month === month)
    .map((b) =>
      selectBudgetStatus(
        {
          id: b.id,
          categoryId: b.categoryId,
          categoryName: b.categoryName,
          month: b.month,
          currency: b.currency,
          amountMinor: b.amountMinor,
        },
        data.ledger,
        rate,
      ),
    );
  const budgetByCategory = new Map(budgets.map((b) => [b.categoryId, b]));
  const alerts = selectBudgetAlerts(budgets);
  const insights = selectMoneyInsights({
    spending,
    budgets,
    history: earlier,
    projection,
  });

  const savingsRate =
    current && current.incomeMinor > 0n
      ? Number((current.netMinor * 10000n) / current.incomeMinor) / 100
      : null;

  return (
    <div className="space-y-8">
      <PageSection title={`${monthName(month)} at a glance`}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            label="Spent"
            value={spending.totalExpenseDisplay}
            note={`${spending.transactionCount} transactions${
              spending.partial ? " · Partial" : ""
            }`}
          />
          <Kpi
            label="Income"
            value={current?.incomeDisplay ?? "—"}
            note={current?.partial ? "Partial conversion" : undefined}
          />
          <Kpi
            label="Net"
            value={current?.netDisplay ?? "—"}
            note={
              savingsRate == null
                ? "Add income to see a savings rate"
                : `Savings rate ${savingsRate.toFixed(1)}%`
            }
          />
          <Kpi
            label="Month-end pace"
            value={projection.projectedExpenseDisplay ?? "—"}
            note={
              projection.current
                ? `Daily avg ${projection.dailyAverageDisplay ?? "—"}`
                : "Only shown for the current month"
            }
          />
        </div>
        {spending.partial ? (
          <p className="text-xs text-muted-foreground">
            Some amounts are excluded because a USD rate is missing for this
            month. Set a rate below.
          </p>
        ) : null}
      </PageSection>

      {alerts.length > 0 ? (
        <PageSection title="Budget watch">
          <SurfaceCard className="space-y-2">
            {alerts.map((alert) => {
              const f = formatBudgetStatus(alert.status);
              return (
                <button
                  key={alert.status.categoryId}
                  type="button"
                  onClick={() => onSelectCategory(alert.status.categoryId)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40"
                >
                  <span className="font-medium">
                    {alert.status.categoryName}
                  </span>
                  <span
                    className={
                      alert.level === "over"
                        ? "text-destructive"
                        : "text-foreground"
                    }
                  >
                    {alert.percent}% used
                    <span className="ml-2 text-xs text-muted-foreground">
                      {alert.level === "over"
                        ? `${f.overageDisplay} over`
                        : `${f.remainingDisplay} left`}
                    </span>
                  </span>
                </button>
              );
            })}
            <p className="text-xs text-muted-foreground">
              A category warns you from 80% of its budget.
            </p>
          </SurfaceCard>
        </PageSection>
      ) : null}

      <PageSection title="Where the money went">
        {spending.byCategory.length === 0 ? (
          <EmptyState message="No expenses this month yet." />
        ) : (
          <SurfaceCard className="space-y-3">
            {spending.byCategory.map((category) => {
              const status = budgetByCategory.get(category.categoryId);
              const f = status ? formatBudgetStatus(status) : null;
              const active = selectedCategoryId === category.categoryId;
              return (
                <button
                  key={category.categoryId}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onSelectCategory(active ? null : category.categoryId)
                  }
                  className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                    active
                      ? "border-primary/60 bg-accent/60"
                      : "border-border/60 hover:bg-muted/40"
                  }`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">
                      {category.categoryName}
                      {category.partial ? " · Partial" : ""}
                    </span>
                    <span className="tabular-nums">
                      {category.expenseDisplay} · {category.sharePercent.toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{
                        width: `${Math.min(100, Math.max(2, category.sharePercent))}%`,
                      }}
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {category.transactionCount} transaction
                      {category.transactionCount === 1 ? "" : "s"}
                    </span>
                    {f ? (
                      <span>
                        {f.overageMinor > 0n
                          ? `${f.overageDisplay} over budget`
                          : `${f.remainingDisplay} left of ${f.budgetDisplay}`}
                      </span>
                    ) : (
                      <span>No budget</span>
                    )}
                  </div>
                </button>
              );
            })}
          </SurfaceCard>
        )}
      </PageSection>

      <PageSection title="Daily spending">
        <SurfaceCard>
          {daily.points.length === 0 ? (
            <EmptyState message="No days in this month." />
          ) : (
            <SpendingHeatmap
              daily={daily}
              today={data.today}
              monthName={monthName(month)}
            />
          )}
        </SurfaceCard>
      </PageSection>

      <PageSection title="Recent months">
        <SurfaceCard>
          <SpendingSparkline months={monthHistory} />
        </SurfaceCard>
        <SurfaceCard className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2">Month</th>
                <th className="px-3 py-2 text-right">Spent</th>
                <th className="px-3 py-2 text-right">Income</th>
                <th className="px-3 py-2 text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {monthHistory.map((row) => (
                <tr key={row.month} className="border-b border-border/40 last:border-0">
                  <td className="px-3 py-2">{monthName(row.month)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.expenseDisplay}
                    {row.partial ? " · Partial" : ""}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.incomeDisplay}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.netDisplay}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      </PageSection>

      <PageSection title="What stands out">
        <SurfaceCard className="space-y-3">
          {insights.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Add expenses or budgets and Dayboard will point out the patterns.
            </p>
          ) : (
            <ul className="list-inside list-disc space-y-1 text-sm">
              {insights.map((insight) => (
                <li key={insight}>{insight}</li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
            <span className="text-xs text-muted-foreground">Ask AI about</span>
            {[1, 3, 6].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={range === n}
                onClick={() => onRangeChange(n)}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${
                  range === n
                    ? "border-primary/50 bg-accent text-accent-foreground"
                    : "border-border/80 bg-muted/60"
                }`}
              >
                {n === 1 ? "this month" : `${n} months`}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="premium"
              size="sm"
              onClick={() =>
                onAskAi("Where did most of my money go this month?", 1)
              }
            >
              Where did it go?
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onAskAi(
                  "Look at my last 3 months of spending. Where can I cut to save money next month? Give me three concrete changes and the amount each would save.",
                  3,
                )
              }
            >
              How can I save?
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onAskAi(
                  "Compare my last 3 months of spending and tell me what changed.",
                  3,
                )
              }
            >
              Compare 3 months
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            The AI receives category totals, budgets, history, and the
            projection. It never receives notes, account names, or individual
            transactions.
          </p>
        </SurfaceCard>
      </PageSection>
    </div>
  );
}
