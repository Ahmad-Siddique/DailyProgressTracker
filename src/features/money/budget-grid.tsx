"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";
import { copyBudgets, upsertBudget } from "./api";
import {
  formatBudgetStatus,
  formatMinor,
  selectBudgetStatus,
  selectFxRateForMonth,
  shiftMonthKey,
  type BudgetStatus,
  type MonthHistoryRow,
  type SpendingSummary,
} from "./selectors";
import type { MoneyBudget, MoneyData } from "./types";

function majorString(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const major = abs / 100n;
  const cents = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${major.toString()}.${cents}`;
}

function suggestedMinor(
  categoryId: string,
  history: MonthHistoryRow[],
): bigint | null {
  let sum = 0n;
  let months = 0;
  for (const row of history.slice(0, 3)) {
    const match = row.topCategories.find((c) => c.categoryId === categoryId);
    if (!match) continue;
    sum += match.expenseMinor;
    months += 1;
  }
  if (months === 0) return null;
  return sum / BigInt(months);
}

function BudgetRow({
  categoryId,
  categoryName,
  budget,
  status,
  spentDisplay,
  spentPartial,
  suggestion,
  month,
  currency,
  onSaved,
}: {
  categoryId: string;
  categoryName: string;
  budget: MoneyBudget | null;
  status: BudgetStatus | null;
  spentDisplay: string;
  spentPartial: boolean;
  suggestion: bigint | null;
  month: string;
  currency: "PKR" | "USD";
  onSaved: () => void;
}) {
  const [value, setValue] = React.useState(
    budget ? majorString(budget.amountMinor) : "",
  );
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setValue(budget ? majorString(budget.amountMinor) : "");
    setError(null);
  }, [budget?.id, budget?.amountMinor, month]);

  const statusDisplay = status ? formatBudgetStatus(status) : null;
  const disabled = saving || value.trim() === "";

  async function save() {
    if (disabled) return;
    const parsed = Number.parseFloat(value.replace(/,/g, ""));
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Enter a valid amount.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await upsertBudget(createClient(), {
        id: budget?.id,
        categoryId,
        month,
        currency,
        amountMinor: BigInt(Math.round(parsed * 100)),
        baseVersion: budget?.version,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <tr className="border-b border-border/40 last:border-0">
      <td className="px-3 py-2">
        <span className="font-medium">{categoryName}</span>
        {statusDisplay?.partial || spentPartial ? (
          <span className="ml-2 text-xs text-muted-foreground">Partial</span>
        ) : null}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{spentDisplay}</td>
      <td className="px-3 py-2">
        <div className="flex items-center justify-end gap-1">
          <Input
            aria-label={`Budget for ${categoryName}`}
            className="w-28 text-right"
            inputMode="decimal"
            placeholder={suggestion ? majorString(suggestion) : "0.00"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void save()}
            disabled={disabled}
          >
            {saving ? "…" : "Save"}
          </Button>
        </div>
        {suggestion && !budget ? (
          <button
            type="button"
            className="mt-1 w-full text-right text-xs underline"
            onClick={() => setValue(majorString(suggestion))}
          >
            Use 3-month avg {formatMinor(suggestion, currency)}
          </button>
        ) : null}
        {error ? (
          <p role="alert" className="mt-1 text-right text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </td>
      <td className="px-3 py-2 text-right text-sm tabular-nums">
        {statusDisplay ? (
          statusDisplay.overageMinor > 0n ? (
            <span className="text-destructive">
              {statusDisplay.overageDisplay} over
            </span>
          ) : (
            <span>{statusDisplay.remainingDisplay} left</span>
          )
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
    </tr>
  );
}

export function BudgetGrid({
  data,
  month,
  spending,
  history,
}: {
  data: MoneyData;
  month: string;
  spending: SpendingSummary;
  history: MonthHistoryRow[];
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState<string | null>(null);
  const expenseCategories = data.categories.filter(
    (c) => c.archivedAt == null && c.kind === "expense",
  );
  const budgets = data.budgets.filter((b) => b.month === month);
  const byCategory = new Map(budgets.map((b) => [b.categoryId, b]));
  const rate = selectFxRateForMonth(data.rates, month);
  const previousMonth = shiftMonthKey(month, -1);
  const canCopy = data.budgets.some((b) => b.month === previousMonth);

  async function invalidate() {
    await queryClient.invalidateQueries({ queryKey: ["money"] });
  }

  async function copy() {
    setStatus(null);
    const result = await copyBudgets(
      createClient(),
      previousMonth,
      month,
    );
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    setStatus("Copied last month. Existing budgets were left unchanged.");
    await invalidate();
  }

  if (expenseCategories.length === 0) {
    return (
      <PageSection title="Budgets">
        <SurfaceCard className="text-sm text-muted-foreground">
          Add an expense category to set a monthly budget.
        </SurfaceCard>
      </PageSection>
    );
  }

  return (
    <PageSection title="Budgets">
      <SurfaceCard className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-2">Category</th>
              <th className="px-3 py-2 text-right">Spent</th>
              <th className="px-3 py-2 text-right">Budget</th>
              <th className="px-3 py-2 text-right">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {expenseCategories.map((category) => {
              const budget = byCategory.get(category.id) ?? null;
              const status = budget
                ? selectBudgetStatus(
                    {
                      id: budget.id,
                      categoryId: budget.categoryId,
                      categoryName: budget.categoryName,
                      month: budget.month,
                      currency: budget.currency,
                      amountMinor: budget.amountMinor,
                    },
                    data.ledger,
                    rate,
                  )
                : null;
              const spentRow = spending.byCategory.find(
                (row) => row.categoryId === category.id,
              );
              return (
                <BudgetRow
                  key={category.id}
                  categoryId={category.id}
                  categoryName={category.name}
                  budget={budget}
                  status={status}
                  spentDisplay={
                    spentRow?.expenseDisplay ??
                    formatMinor(0n, data.reportingCurrency)
                  }
                  spentPartial={spentRow?.partial ?? false}
                  suggestion={suggestedMinor(category.id, history)}
                  month={month}
                  currency={data.reportingCurrency}
                  onSaved={() => void invalidate()}
                />
              );
            })}
          </tbody>
        </table>
      </SurfaceCard>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void copy()}
          disabled={!canCopy}
        >
          Copy last month
        </Button>
        <span className="text-xs text-muted-foreground">
          Total spent this month: {spending.totalExpenseDisplay}
          {spending.partial ? " · Partial" : ""}
        </span>
      </div>
      {status ? (
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
      ) : null}
    </PageSection>
  );
}
