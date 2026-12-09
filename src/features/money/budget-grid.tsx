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

type BudgetItem = {
  categoryId: string;
  categoryName: string;
  budget: MoneyBudget | null;
  status: ReturnType<typeof formatBudgetStatus> | null;
  spentDisplay: string;
  partial: boolean;
  suggestion: bigint | null;
};

function useBudgetDraft(
  item: BudgetItem,
  month: string,
  currency: "PKR" | "USD",
  onSaved: () => void,
) {
  const [value, setValue] = React.useState(
    item.budget ? majorString(item.budget.amountMinor) : "",
  );
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const budgetId = item.budget?.id;
  const budgetMinor = item.budget?.amountMinor;

  React.useEffect(() => {
    setValue(budgetMinor != null ? majorString(budgetMinor) : "");
    setError(null);
  }, [budgetId, budgetMinor, month]);

  async function save() {
    if (saving || value.trim() === "") return;
    const parsed = Number.parseFloat(value.replace(/,/g, ""));
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Enter a valid amount.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await upsertBudget(createClient(), {
        id: budgetId,
        categoryId: item.categoryId,
        month,
        currency,
        amountMinor: BigInt(Math.round(parsed * 100)),
        baseVersion: item.budget?.version,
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

  return {
    value,
    setValue,
    saving,
    error,
    disabled: saving || value.trim() === "",
    save,
  };
}

function BudgetField({
  item,
  month,
  currency,
  onSaved,
  align,
}: {
  item: BudgetItem;
  month: string;
  currency: "PKR" | "USD";
  onSaved: () => void;
  align: "row" | "column";
}) {
  const draft = useBudgetDraft(item, month, currency, onSaved);
  const suggestion = item.suggestion;

  const inRow = align === "row";

  return (
    <div className={inRow ? "space-y-1" : "space-y-2"}>
      <div className={inRow ? "flex items-center justify-end gap-1" : "flex items-end gap-2"}>
        <label
          className={
            inRow ? "sr-only" : "min-w-0 flex-1 text-xs text-muted-foreground"
          }
        >
          {inRow ? null : "Budget"}
          <Input
            aria-label={`Budget for ${item.categoryName}`}
            className={inRow ? "w-28 text-right" : "mt-1 w-full text-right"}
            inputMode="decimal"
            placeholder={suggestion ? majorString(suggestion) : "0.00"}
            value={draft.value}
            onChange={(e) => draft.setValue(e.target.value)}
          />
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void draft.save()}
          disabled={draft.disabled}
        >
          {draft.saving ? "…" : "Save"}
        </Button>
      </div>
      {suggestion && !item.budget ? (
        <button
          type="button"
          className={
            inRow
              ? "w-full text-right text-xs underline"
              : "db-tap-y w-full text-left text-xs underline"
          }
          onClick={() => draft.setValue(majorString(suggestion))}
        >
          Use 3-month avg {formatMinor(suggestion, currency)}
        </button>
      ) : null}
      {draft.error ? (
        <p
          role="alert"
          className={
            inRow
              ? "text-right text-xs text-destructive"
              : "text-xs text-destructive"
          }
        >
          {draft.error}
        </p>
      ) : null}
    </div>
  );
}

function usedPercent(status: NonNullable<BudgetItem["status"]>): number | null {
  if (status.budgetMinor <= 0n) return null;
  return Number((status.actualMinor * 100n) / status.budgetMinor);
}

function BudgetRow({
  item,
  month,
  currency,
  onSaved,
}: {
  item: BudgetItem;
  month: string;
  currency: "PKR" | "USD";
  onSaved: () => void;
}) {
  const status = item.status;
  const percent = status ? usedPercent(status) : null;
  return (
    <tr data-testid="budget-item" className="border-b border-border/40 last:border-0">
      <td className="px-3 py-2">
        <span className="font-medium">{item.categoryName}</span>
        {item.partial ? (
          <span className="ml-2 text-xs text-muted-foreground">Partial</span>
        ) : null}
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{item.spentDisplay}</td>
      <td className="px-3 py-2">
        <BudgetField
          item={item}
          month={month}
          currency={currency}
          onSaved={onSaved}
          align="row"
        />
      </td>
      <td className="px-3 py-2 text-right text-sm tabular-nums">
        {status ? (
          status.overageMinor > 0n ? (
            <span className="text-destructive">
              {status.overageDisplay} over
            </span>
          ) : (
            <span>{status.remainingDisplay} left</span>
          )
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
        {percent != null ? (
          <span
            className={`mt-0.5 block text-xs ${
              percent >= 80 ? "text-destructive" : "text-muted-foreground"
            }`}
          >
            {percent}% used
          </span>
        ) : null}
      </td>
    </tr>
  );
}

function BudgetCard({
  item,
  month,
  currency,
  onSaved,
}: {
  item: BudgetItem;
  month: string;
  currency: "PKR" | "USD";
  onSaved: () => void;
}) {
  const status = item.status;
  return (
    <div data-testid="budget-item" className="db-surface space-y-2 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{item.categoryName}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          Spent {item.spentDisplay}
          {item.partial ? " · Partial" : ""}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {status ? (
          status.overageMinor > 0n ? (
            <span className="text-destructive">
              {status.overageDisplay} over budget
            </span>
          ) : (
            <span>{status.remainingDisplay} left</span>
          )
        ) : (
          "No budget set"
        )}
        {status ? (
          <span
            className={`ml-1 ${
              usedPercent(status) != null && usedPercent(status)! >= 80
                ? "text-destructive"
                : ""
            }`}
          >
            · {usedPercent(status) ?? 0}% used
          </span>
        ) : null}
      </p>
      <BudgetField
        item={item}
        month={month}
        currency={currency}
        onSaved={onSaved}
        align="column"
      />
    </div>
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

  const items: BudgetItem[] = expenseCategories.map((category) => {
    const budget = byCategory.get(category.id) ?? null;
    const spentRow = spending.byCategory.find(
      (row) => row.categoryId === category.id,
    );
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
    return {
      categoryId: category.id,
      categoryName: category.name,
      budget,
      status: status ? formatBudgetStatus(status) : null,
      spentDisplay:
        spentRow?.expenseDisplay ?? formatMinor(0n, data.reportingCurrency),
      partial: (status?.partial ?? false) || (spentRow?.partial ?? false),
      suggestion: suggestedMinor(category.id, history),
    };
  });

  return (
    <PageSection title="Budgets">
      <div className="grid gap-2 md:hidden">
        {items.map((item) => (
          <BudgetCard
            key={item.categoryId}
            item={item}
            month={month}
            currency={data.reportingCurrency}
            onSaved={() => void invalidate()}
          />
        ))}
      </div>
      <SurfaceCard className="hidden overflow-x-auto p-0 md:block">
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
            {items.map((item) => (
              <BudgetRow
                key={item.categoryId}
                item={item}
                month={month}
                currency={data.reportingCurrency}
                onSaved={() => void invalidate()}
              />
            ))}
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
