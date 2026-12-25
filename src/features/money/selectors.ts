import { shiftLocalDate } from "@/lib/clock";
import {
  convertMinor,
  roundHalfAwayFromZero,
  type Currency,
} from "./minor";
import type { MoneyTarget } from "./types";

export type { Currency } from "./minor";

export type LedgerEntryRow = {
  id: string;
  accountId: string;
  categoryId: string | null;
  kind: "expense" | "income" | "transfer";
  amountMinor: bigint;
  currency: Currency;
  occurredOn: string;
  voidedAt: string | null;
  transferLeg: "out" | "in" | null;
  note?: string | null;
  tags?: string[];
  paymentMethod?: string | null;
  targetId?: string | null;
  recurringId?: string | null;
  version?: number;
};

export type AccountRow = {
  id: string;
  openingBalanceMinor: bigint;
};

export function selectAccountBalance(
  account: AccountRow,
  entries: LedgerEntryRow[],
): bigint {
  let balance = account.openingBalanceMinor;
  for (const e of entries) {
    if (e.voidedAt != null || e.accountId !== account.id) continue;
    if (e.kind === "income") balance += e.amountMinor;
    else if (e.kind === "expense") balance -= e.amountMinor;
    else if (e.kind === "transfer") {
      if (e.transferLeg === "out") balance -= e.amountMinor;
      else if (e.transferLeg === "in") balance += e.amountMinor;
    }
  }
  return balance;
}

export function selectSpendByCurrency(
  entries: LedgerEntryRow[],
  localDate: string,
): { PKR: bigint; USD: bigint } {
  const out = { PKR: 0n, USD: 0n };
  for (const e of entries) {
    if (e.voidedAt != null || e.kind !== "expense") continue;
    if (e.occurredOn !== localDate) continue;
    out[e.currency] += e.amountMinor;
  }
  return out;
}

export type BudgetInput = {
  id: string;
  categoryId: string;
  categoryName: string;
  month: string;
  currency: Currency;
  amountMinor: bigint;
};

export type BudgetStatus = {
  categoryId: string;
  categoryName: string;
  currency: Currency;
  budgetMinor: bigint;
  actualMinor: bigint;
  remainingMinor: bigint;
  overageMinor: bigint;
  partial: boolean;
  excludedExpenseCount: number;
};

function monthFirstDay(monthKey: string): string {
  return `${monthKey}-01`;
}

function monthLastDay(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 1970, (m ?? 1), 0));
  const yyyy = last.getUTCFullYear();
  const mm = String(last.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(last.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** First and last calendar day of a month key. */
export function monthRange(monthKey: string): { from: string; to: string } {
  return { from: monthFirstDay(monthKey), to: monthLastDay(monthKey) };
}

export function selectBudgetStatus(
  budget: BudgetInput,
  expenses: LedgerEntryRow[],
  rate: { pkrMinorPerUsd: bigint } | { missing: true },
): BudgetStatus {
  const { from, to } = monthRange(budget.month);
  let actualMinor = 0n;
  let excludedExpenseCount = 0;

  for (const e of expenses) {
    if (
      e.voidedAt != null ||
      e.kind !== "expense" ||
      e.categoryId !== budget.categoryId
    ) {
      continue;
    }
    if (e.occurredOn < from || e.occurredOn > to) continue;

    if (e.currency === budget.currency) {
      actualMinor += e.amountMinor;
    } else if ("missing" in rate) {
      excludedExpenseCount += 1;
    } else {
      actualMinor += convertMinor(
        e.amountMinor,
        e.currency,
        budget.currency,
        rate.pkrMinorPerUsd,
      );
    }
  }

  const remainingMinor = budget.amountMinor - actualMinor;
  const overageMinor = remainingMinor < 0n ? -remainingMinor : 0n;

  return {
    categoryId: budget.categoryId,
    categoryName: budget.categoryName,
    currency: budget.currency,
    budgetMinor: budget.amountMinor,
    actualMinor,
    remainingMinor,
    overageMinor,
    partial: excludedExpenseCount > 0,
    excludedExpenseCount,
  };
}

export type MonthlyCashflow = {
  byCurrency: {
    PKR: { incomeMinor: bigint; expenseMinor: bigint; netMinor: bigint };
    USD: { incomeMinor: bigint; expenseMinor: bigint; netMinor: bigint };
  };
  transfersExcluded: true;
  converted: {
    currency: Currency;
    netMinor: bigint | null;
    excludedCurrencies: Currency[];
  };
};

export function selectMonthlyCashflow(
  entries: LedgerEntryRow[],
  month: string,
  reportingCurrency: Currency,
  rate: { pkrMinorPerUsd: bigint } | { missing: true },
): MonthlyCashflow {
  const { from, to } = monthRange(month);
  const byCurrency = {
    PKR: { incomeMinor: 0n, expenseMinor: 0n, netMinor: 0n },
    USD: { incomeMinor: 0n, expenseMinor: 0n, netMinor: 0n },
  };

  for (const e of entries) {
    if (e.voidedAt != null || e.kind === "transfer") continue;
    if (e.occurredOn < from || e.occurredOn > to) continue;
    if (e.kind === "income") byCurrency[e.currency].incomeMinor += e.amountMinor;
  }
  for (const e of entries) {
    if (e.voidedAt != null || e.kind === "transfer") continue;
    if (e.occurredOn < from || e.occurredOn > to) continue;
    if (e.kind === "expense") byCurrency[e.currency].expenseMinor += e.amountMinor;
  }

  for (const cur of ["PKR", "USD"] as const) {
    byCurrency[cur].netMinor =
      byCurrency[cur].incomeMinor - byCurrency[cur].expenseMinor;
  }

  const excludedCurrencies: Currency[] = [];
  let convertedNet = 0n;
  let canConvert = true;

  for (const cur of ["PKR", "USD"] as const) {
    const net = byCurrency[cur].netMinor;
    if (net === 0n) continue;
    if (cur === reportingCurrency) {
      convertedNet += net;
    } else if ("missing" in rate) {
      excludedCurrencies.push(cur);
      canConvert = false;
    } else {
      convertedNet += convertMinor(
        net,
        cur,
        reportingCurrency,
        rate.pkrMinorPerUsd,
      );
    }
  }

  return {
    byCurrency,
    transfersExcluded: true,
    converted: {
      currency: reportingCurrency,
      netMinor: canConvert ? convertedNet : null,
      excludedCurrencies,
    },
  };
}

export type FxRateRow = {
  id: string;
  effectiveOn: string;
  pkrMinorPerUsd: bigint;
};

export function selectFxRateForMonth(
  rates: FxRateRow[],
  month: string,
): { id: string; effectiveOn: string; pkrMinorPerUsd: bigint } | { missing: true } {
  const cutoff = monthLastDay(month);
  const sorted = [...rates]
    .filter((r) => r.effectiveOn <= cutoff)
    .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn));
  const hit = sorted[0];
  if (!hit) return { missing: true };
  return {
    id: hit.id,
    effectiveOn: hit.effectiveOn,
    pkrMinorPerUsd: hit.pkrMinorPerUsd,
  };
}

export function formatMinor(amountMinor: bigint, currency: Currency): string {
  const scale = 2;
  const negative = amountMinor < 0n;
  const abs = negative ? -amountMinor : amountMinor;
  const major = abs / 100n;
  const minor = abs % 100n;
  const frac = minor.toString().padStart(scale, "0");
  const majorStr = major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${currency} ${majorStr}.${frac}`;
}

export function formatBudgetStatus(status: BudgetStatus) {
  return {
    ...status,
    budgetDisplay: formatMinor(status.budgetMinor, status.currency),
    actualDisplay: formatMinor(status.actualMinor, status.currency),
    remainingDisplay: formatMinor(status.remainingMinor, status.currency),
    overageDisplay: formatMinor(status.overageMinor, status.currency),
  };
}

export function formatCashflow(flow: MonthlyCashflow) {
  const fmt = (n: bigint, c: Currency) => formatMinor(n, c);
  return {
    ...flow,
    byCurrency: {
      PKR: {
        ...flow.byCurrency.PKR,
        incomeDisplay: fmt(flow.byCurrency.PKR.incomeMinor, "PKR"),
        expenseDisplay: fmt(flow.byCurrency.PKR.expenseMinor, "PKR"),
        netDisplay: fmt(flow.byCurrency.PKR.netMinor, "PKR"),
      },
      USD: {
        ...flow.byCurrency.USD,
        incomeDisplay: fmt(flow.byCurrency.USD.incomeMinor, "USD"),
        expenseDisplay: fmt(flow.byCurrency.USD.expenseMinor, "USD"),
        netDisplay: fmt(flow.byCurrency.USD.netMinor, "USD"),
      },
    },
    converted: {
      ...flow.converted,
      convertedDisplay:
        flow.converted.netMinor != null
          ? fmt(flow.converted.netMinor, flow.converted.currency)
          : null,
    },
  };
}

export type CategoryRow = {
  id: string;
  name: string;
  kind: "expense" | "income";
  archivedAt: string | null;
  version?: number;
};

export type CategorySpend = {
  categoryId: string;
  categoryName: string;
  expenseMinor: bigint;
  expenseDisplay: string;
  sharePercent: number;
  transactionCount: number;
  partial: boolean;
  excludedCurrencies: Currency[];
};

export type SpendingSummary = {
  currency: Currency;
  totalExpenseMinor: bigint;
  totalExpenseDisplay: string;
  transactionCount: number;
  partial: boolean;
  excludedCurrencies: Currency[];
  byCategory: CategorySpend[];
};

export type DailyExpensePoint = {
  date: string;
  day: number;
  expenseMinor: bigint;
  expenseDisplay: string;
};

export type DailyExpense = {
  currency: Currency;
  points: DailyExpensePoint[];
  totalExpenseMinor: bigint;
  totalExpenseDisplay: string;
  partial: boolean;
  excludedCurrencies: Currency[];
};

export type MonthProjection = {
  current: boolean;
  daysElapsed: number;
  daysInMonth: number;
  dailyAverageMinor: bigint | null;
  dailyAverageDisplay: string | null;
  projectedExpenseMinor: bigint | null;
  projectedExpenseDisplay: string | null;
  projectedNetMinor: bigint | null;
  projectedNetDisplay: string | null;
};

export type MonthHistoryRow = {
  month: string;
  currency: Currency;
  incomeMinor: bigint;
  incomeDisplay: string;
  expenseMinor: bigint;
  expenseDisplay: string;
  netMinor: bigint;
  netDisplay: string;
  partial: boolean;
  excludedCurrencies: Currency[];
  topCategories: Array<{
    categoryId: string;
    categoryName: string;
    expenseMinor: bigint;
    expenseDisplay: string;
    sharePercent: number;
  }>;
};

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthDays(monthKey: string): number {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
}

function categoryName(id: string, categories: CategoryRow[]): string {
  return categories.find((c) => c.id === id)?.name ?? "Uncategorized";
}

/** Expense totals in the reporting currency, grouped by category. */
export function selectCategorySpending(
  entries: LedgerEntryRow[],
  month: string,
  categories: CategoryRow[],
  rate: { pkrMinorPerUsd: bigint } | { missing: true },
  reportingCurrency: Currency,
): SpendingSummary {
  const { from, to } = monthRange(month);
  const buckets = new Map<
    string,
    {
      categoryId: string;
      categoryName: string;
      expenseMinor: bigint;
      transactionCount: number;
      excluded: Set<Currency>;
    }
  >();
  const excludedCurrencies = new Set<Currency>();
  let totalExpenseMinor = 0n;
  let transactionCount = 0;
  let partial = false;

  for (const e of entries) {
    if (e.voidedAt != null || e.kind !== "expense") continue;
    if (e.occurredOn < from || e.occurredOn > to) continue;
    const categoryId = e.categoryId ?? "uncategorized";
    let bucket = buckets.get(categoryId);
    if (!bucket) {
      bucket = {
        categoryId,
        categoryName:
          categoryId === "uncategorized"
            ? "Uncategorized"
            : categoryName(categoryId, categories),
        expenseMinor: 0n,
        transactionCount: 0,
        excluded: new Set<Currency>(),
      };
      buckets.set(categoryId, bucket);
    }

    let amount = e.amountMinor;
    if (e.currency !== reportingCurrency) {
      if ("missing" in rate) {
        partial = true;
        excludedCurrencies.add(e.currency);
        bucket.excluded.add(e.currency);
        continue;
      }
      amount = convertMinor(
        e.amountMinor,
        e.currency,
        reportingCurrency,
        rate.pkrMinorPerUsd,
      );
    }

    bucket.expenseMinor += amount;
    bucket.transactionCount += 1;
    totalExpenseMinor += amount;
    transactionCount += 1;
  }

  const byCategory = [...buckets.values()]
    .filter((b) => b.transactionCount > 0)
    .map((b) => ({
      categoryId: b.categoryId,
      categoryName: b.categoryName,
      expenseMinor: b.expenseMinor,
      expenseDisplay: formatMinor(b.expenseMinor, reportingCurrency),
      sharePercent:
        totalExpenseMinor === 0n
          ? 0
          : Number((b.expenseMinor * 10000n) / totalExpenseMinor) / 100,
      transactionCount: b.transactionCount,
      partial: b.excluded.size > 0,
      excludedCurrencies: [...b.excluded],
    }))
    .sort((a, b) => {
      if (a.expenseMinor === b.expenseMinor) {
        return a.categoryName.localeCompare(b.categoryName);
      }
      return a.expenseMinor > b.expenseMinor ? -1 : 1;
    });

  return {
    currency: reportingCurrency,
    totalExpenseMinor,
    totalExpenseDisplay: formatMinor(totalExpenseMinor, reportingCurrency),
    transactionCount,
    partial,
    excludedCurrencies: [...excludedCurrencies],
    byCategory,
  };
}

/** One point for every day of the month, in the reporting currency. */
export function selectDailyExpense(
  entries: LedgerEntryRow[],
  month: string,
  rate: { pkrMinorPerUsd: bigint } | { missing: true },
  reportingCurrency: Currency,
): DailyExpense {
  const { from, to } = monthRange(month);
  const days = monthDays(month);
  const points: DailyExpensePoint[] = Array.from({ length: days }, (_, i) => {
    const day = i + 1;
    const date = `${month}-${String(day).padStart(2, "0")}`;
    return {
      date,
      day,
      expenseMinor: 0n,
      expenseDisplay: formatMinor(0n, reportingCurrency),
    };
  });
  const excludedCurrencies = new Set<Currency>();
  let partial = false;

  for (const e of entries) {
    if (e.voidedAt != null || e.kind !== "expense") continue;
    if (e.occurredOn < from || e.occurredOn > to) continue;
    let amount = e.amountMinor;
    if (e.currency !== reportingCurrency) {
      if ("missing" in rate) {
        partial = true;
        excludedCurrencies.add(e.currency);
        continue;
      }
      amount = convertMinor(
        e.amountMinor,
        e.currency,
        reportingCurrency,
        rate.pkrMinorPerUsd,
      );
    }
    const day = Number(e.occurredOn.slice(8, 10));
    const point = points[day - 1];
    if (!point) continue;
    point.expenseMinor += amount;
    point.expenseDisplay = formatMinor(point.expenseMinor, reportingCurrency);
  }

  const totalExpenseMinor = points.reduce((sum, p) => sum + p.expenseMinor, 0n);
  return {
    currency: reportingCurrency,
    points,
    totalExpenseMinor,
    totalExpenseDisplay: formatMinor(totalExpenseMinor, reportingCurrency),
    partial,
    excludedCurrencies: [...excludedCurrencies],
  };
}

/** Month-end pace for the owner's current month only. */
export function selectMonthProjection(
  spending: SpendingSummary,
  cashflow: MonthlyCashflow,
  month: string,
  today: string,
): MonthProjection {
  const daysInMonth = monthDays(month);
  const current = month === today.slice(0, 7);
  if (!current) {
    return {
      current: false,
      daysElapsed: daysInMonth,
      daysInMonth,
      dailyAverageMinor: null,
      dailyAverageDisplay: null,
      projectedExpenseMinor: null,
      projectedExpenseDisplay: null,
      projectedNetMinor: null,
      projectedNetDisplay: null,
    };
  }

  const day = Number(today.slice(8, 10));
  const daysElapsed = Math.min(Math.max(day, 1), daysInMonth);
  const dailyAverageMinor = roundHalfAwayFromZero(
    spending.totalExpenseMinor,
    BigInt(daysElapsed),
  );
  const projectedExpenseMinor = dailyAverageMinor * BigInt(daysInMonth);
  const projectedNetMinor =
    cashflow.converted.netMinor == null
      ? null
      : cashflow.converted.netMinor +
        spending.totalExpenseMinor -
        projectedExpenseMinor;

  return {
    current: true,
    daysElapsed,
    daysInMonth,
    dailyAverageMinor,
    dailyAverageDisplay: formatMinor(dailyAverageMinor, spending.currency),
    projectedExpenseMinor,
    projectedExpenseDisplay: formatMinor(
      projectedExpenseMinor,
      spending.currency,
    ),
    projectedNetMinor,
    projectedNetDisplay:
      projectedNetMinor == null
        ? null
        : formatMinor(projectedNetMinor, spending.currency),
  };
}

function convertedIncome(
  entries: LedgerEntryRow[],
  month: string,
  rate: { pkrMinorPerUsd: bigint } | { missing: true },
  reportingCurrency: Currency,
): { incomeMinor: bigint; partial: boolean; excludedCurrencies: Currency[] } {
  const { from, to } = monthRange(month);
  const excluded = new Set<Currency>();
  let incomeMinor = 0n;

  for (const e of entries) {
    if (e.voidedAt != null || e.kind !== "income") continue;
    if (e.occurredOn < from || e.occurredOn > to) continue;
    if (e.currency !== reportingCurrency) {
      if ("missing" in rate) {
        excluded.add(e.currency);
        continue;
      }
      incomeMinor += convertMinor(
        e.amountMinor,
        e.currency,
        reportingCurrency,
        rate.pkrMinorPerUsd,
      );
    } else {
      incomeMinor += e.amountMinor;
    }
  }

  return {
    incomeMinor,
    partial: excluded.size > 0,
    excludedCurrencies: [...excluded],
  };
}

/** `count` months ending at `endMonth`, newest first. */
export function selectMonthlyHistory(
  entries: LedgerEntryRow[],
  endMonth: string,
  count: number,
  categories: CategoryRow[],
  rates: FxRateRow[],
  reportingCurrency: Currency,
  maxCategories = 6,
): { months: MonthHistoryRow[] } {
  const months: MonthHistoryRow[] = [];
  const total = Math.max(0, Math.min(12, Math.trunc(count)));

  for (let i = 0; i < total; i++) {
    const month = shiftMonthKey(endMonth, -i);
    const rate = selectFxRateForMonth(rates, month);
    const income = convertedIncome(entries, month, rate, reportingCurrency);
    const spending = selectCategorySpending(
      entries,
      month,
      categories,
      rate,
      reportingCurrency,
    );
    const netMinor = income.incomeMinor - spending.totalExpenseMinor;
    const excluded = new Set<Currency>([
      ...income.excludedCurrencies,
      ...spending.excludedCurrencies,
    ]);

    months.push({
      month,
      currency: reportingCurrency,
      incomeMinor: income.incomeMinor,
      incomeDisplay: formatMinor(income.incomeMinor, reportingCurrency),
      expenseMinor: spending.totalExpenseMinor,
      expenseDisplay: spending.totalExpenseDisplay,
      netMinor,
      netDisplay: formatMinor(netMinor, reportingCurrency),
      partial: income.partial || spending.partial,
      excludedCurrencies: [...excluded],
      topCategories: spending.byCategory.slice(0, maxCategories).map((c) => ({
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        expenseMinor: c.expenseMinor,
        expenseDisplay: c.expenseDisplay,
        sharePercent: c.sharePercent,
      })),
    });
  }

  return { months };
}

export type SafeToSpend = {
  hasBudget: boolean;
  remainingMinor: bigint;
  perDayMinor: bigint;
  perDayDisplay: string;
  remainingDisplay: string;
  daysLeft: number;
  partial: boolean;
};

/**
 * What is left of the month's budgets, shared across the days that remain.
 * Only categories with a budget count, so the number matches the budget grid.
 */
export function selectSafeToSpend(input: {
  entries: LedgerEntryRow[];
  budgets: BudgetInput[];
  month: string;
  today: string;
  rate: { pkrMinorPerUsd: bigint } | { missing: true };
  reportingCurrency: Currency;
}): SafeToSpend {
  const { entries, budgets, month, today, rate, reportingCurrency } = input;
  let budgetedMinor = 0n;
  let spentMinor = 0n;
  let partial = false;

  for (const budget of budgets) {
    if (budget.month !== month) continue;
    const status = selectBudgetStatus(budget, entries, rate);
    if (status.partial) partial = true;

    if (budget.currency === reportingCurrency) {
      budgetedMinor += budget.amountMinor;
      spentMinor += status.actualMinor;
      continue;
    }
    if ("missing" in rate) {
      partial = true;
      continue;
    }
    budgetedMinor += convertMinor(
      budget.amountMinor,
      budget.currency,
      reportingCurrency,
      rate.pkrMinorPerUsd,
    );
    spentMinor += convertMinor(
      status.actualMinor,
      budget.currency,
      reportingCurrency,
      rate.pkrMinorPerUsd,
    );
  }

  const daysInMonth = monthDays(month);
  // A past month counts as fully spent; a future month counts from day one.
  const day =
    month === today.slice(0, 7) ? Number(today.slice(8, 10)) : daysInMonth;
  const daysLeft = Math.max(1, daysInMonth - day + 1);
  const remainingMinor = budgetedMinor - spentMinor;
  const perDayMinor = remainingMinor / BigInt(daysLeft);

  return {
    hasBudget: budgetedMinor > 0n,
    remainingMinor,
    perDayMinor,
    perDayDisplay: formatMinor(perDayMinor, reportingCurrency),
    remainingDisplay: formatMinor(remainingMinor, reportingCurrency),
    daysLeft,
    partial,
  };
}

/** Whole percent of a budget used, or null when no budget is set. */
export function budgetUsedPercent(status: BudgetStatus): number | null {
  if (status.budgetMinor <= 0n) return null;
  return Number((status.actualMinor * 100n) / status.budgetMinor);
}

export type BudgetAlert = {
  status: BudgetStatus;
  percent: number;
  level: "near" | "over";
};

/** Budgets at or past the warning line, most used first. */
export function selectBudgetAlerts(budgets: BudgetStatus[]): BudgetAlert[] {
  const out: BudgetAlert[] = [];
  for (const status of budgets) {
    const percent = budgetUsedPercent(status);
    if (percent == null || percent < 80) continue;
    out.push({
      status,
      percent,
      level: status.overageMinor > 0n ? "over" : "near",
    });
  }
  return out.sort((a, b) => b.percent - a.percent);
}

export type TagTotal = {
  tag: string;
  expenseMinor: bigint;
  expenseDisplay: string;
  count: number;
  partial: boolean;
};

/** Expense totals per tag for one month, in the reporting currency. */
export function selectTagTotals(
  entries: LedgerEntryRow[],
  month: string,
  rate: { pkrMinorPerUsd: bigint } | { missing: true },
  reportingCurrency: Currency,
): TagTotal[] {
  const { from, to } = monthRange(month);
  const buckets = new Map<
    string,
    { tag: string; expenseMinor: bigint; count: number; partial: boolean }
  >();

  for (const entry of entries) {
    if (entry.voidedAt != null || entry.kind !== "expense") continue;
    if (entry.occurredOn < from || entry.occurredOn > to) continue;
    if (!entry.tags || entry.tags.length === 0) continue;

    let amount = entry.amountMinor;
    let partial = false;
    if (entry.currency !== reportingCurrency) {
      if ("missing" in rate) {
        partial = true;
        amount = 0n;
      } else {
        amount = convertMinor(
          entry.amountMinor,
          entry.currency,
          reportingCurrency,
          rate.pkrMinorPerUsd,
        );
      }
    }

    for (const tag of entry.tags) {
      const key = tag.toLowerCase();
      const bucket = buckets.get(key) ?? {
        tag,
        expenseMinor: 0n,
        count: 0,
        partial: false,
      };
      bucket.expenseMinor += amount;
      bucket.count += 1;
      bucket.partial = bucket.partial || partial;
      buckets.set(key, bucket);
    }
  }

  return [...buckets.values()]
    .sort((a, b) =>
      a.expenseMinor === b.expenseMinor
        ? 0
        : a.expenseMinor > b.expenseMinor
          ? -1
          : 1,
    )
    .map((bucket) => ({
      ...bucket,
      expenseDisplay: formatMinor(bucket.expenseMinor, reportingCurrency),
    }));
}

export type TargetSummary = {
  targetId: string;
  name: string;
  kind: MoneyTarget["kind"];
  currency: Currency;
  depositedMinor: bigint;
  spentMinor: bigint;
  balanceMinor: bigint;
  monthDepositedMinor: bigint;
  monthSpentMinor: bigint;
  depositedDisplay: string;
  spentDisplay: string;
  balanceDisplay: string;
  monthDepositedDisplay: string;
  monthSpentDisplay: string;
  transactionCount: number;
  lastActivityOn: string | null;
};

/**
 * Deposited, spent and remaining money per active target. A deposit is an
 * income row tagged with the target; a payment is an expense row tagged with
 * it. Transfers and voided rows are ignored. Rows in another currency are
 * left out so a target always adds up in its own currency.
 */
export function selectTargetSummaries(
  entries: LedgerEntryRow[],
  targets: MoneyTarget[],
  month?: string,
): TargetSummary[] {
  const active = targets.filter((target) => target.archivedAt == null);
  const byId = new Map(active.map((target) => [target.id, target]));
  const buckets = new Map<
    string,
    {
      deposited: bigint;
      spent: bigint;
      monthDeposited: bigint;
      monthSpent: bigint;
      count: number;
      last: string | null;
    }
  >();
  for (const target of active) {
    buckets.set(target.id, {
      deposited: 0n,
      spent: 0n,
      monthDeposited: 0n,
      monthSpent: 0n,
      count: 0,
      last: null,
    });
  }

  for (const entry of entries) {
    if (entry.voidedAt != null || entry.targetId == null) continue;
    if (entry.kind !== "income" && entry.kind !== "expense") continue;
    const target = byId.get(entry.targetId);
    const bucket = target ? buckets.get(target.id) : null;
    if (!target || !bucket) continue;
    if (entry.currency !== target.currency) continue;
    const inMonth = month ? entry.occurredOn.startsWith(month) : false;
    if (entry.kind === "income") {
      bucket.deposited += entry.amountMinor;
      if (inMonth) bucket.monthDeposited += entry.amountMinor;
    } else {
      bucket.spent += entry.amountMinor;
      if (inMonth) bucket.monthSpent += entry.amountMinor;
    }
    bucket.count += 1;
    if (!bucket.last || entry.occurredOn > bucket.last) {
      bucket.last = entry.occurredOn;
    }
  }

  return active.map((target) => {
    const bucket = buckets.get(target.id)!;
    const balanceMinor = bucket.deposited - bucket.spent;
    return {
      targetId: target.id,
      name: target.name,
      kind: target.kind,
      currency: target.currency,
      depositedMinor: bucket.deposited,
      spentMinor: bucket.spent,
      balanceMinor,
      monthDepositedMinor: bucket.monthDeposited,
      monthSpentMinor: bucket.monthSpent,
      depositedDisplay: formatMinor(bucket.deposited, target.currency),
      spentDisplay: formatMinor(bucket.spent, target.currency),
      balanceDisplay: formatMinor(balanceMinor, target.currency),
      monthDepositedDisplay: formatMinor(
        bucket.monthDeposited,
        target.currency,
      ),
      monthSpentDisplay: formatMinor(bucket.monthSpent, target.currency),
      transactionCount: bucket.count,
      lastActivityOn: bucket.last,
    };
  });
}

export type FrequentExpense = {
  description: string;
  amountMinor: bigint;
  currency: Currency;
  categoryId: string;
  accountId: string;
  paymentMethod: string | null;
  targetId: string | null;
  count: number;
  display: string;
};

/** The expenses the owner repeats most, ready for one-tap chips. */
export function selectFrequentExpenses(
  entries: LedgerEntryRow[],
  today: string,
  days = 90,
  limit = 5,
): FrequentExpense[] {
  const from = shiftLocalDate(today, -days);

  const buckets = new Map<string, FrequentExpense>();
  for (const entry of entries) {
    if (entry.voidedAt != null || entry.kind !== "expense") continue;
    if (entry.occurredOn < from || entry.occurredOn > today) continue;
    const description = entry.note?.trim();
    if (!description || !entry.categoryId) continue;
    const key = `${description.toLowerCase()}|${entry.amountMinor}|${entry.categoryId}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      continue;
    }
    buckets.set(key, {
      description,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
      categoryId: entry.categoryId,
      accountId: entry.accountId,
      paymentMethod: entry.paymentMethod ?? null,
      targetId: entry.targetId ?? null,
      count: 1,
      display: formatMinor(entry.amountMinor, entry.currency),
    });
  }

  return [...buckets.values()]
    .sort((a, b) => {
      if (a.count !== b.count) return b.count - a.count;
      return a.amountMinor > b.amountMinor ? -1 : 1;
    })
    .slice(0, limit);
}

export function shortMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
}

/** Short deterministic observations for the insight card and the AI copy. */
export function selectMoneyInsights(input: {
  spending: SpendingSummary;
  budgets: BudgetStatus[];
  history: MonthHistoryRow[];
  projection: MonthProjection | null;
}): string[] {
  const { spending, budgets, history, projection } = input;
  const insights: string[] = [];

  const over = budgets.find((b) => b.overageMinor > 0n);
  if (over) {
    const f = formatBudgetStatus(over);
    insights.push(`${f.categoryName} is ${f.overageDisplay} over budget.`);
  } else {
    const near = budgets.find(
      (b) => b.budgetMinor > 0n && b.remainingMinor >= 0n && b.remainingMinor * 5n <= b.budgetMinor,
    );
    if (near) {
      const f = formatBudgetStatus(near);
      insights.push(`${f.categoryName} has ${f.remainingDisplay} left this month.`);
    }
  }

  const top = spending.byCategory[0];
  if (top && top.sharePercent >= 20) {
    insights.push(
      `${top.categoryName} is ${top.sharePercent.toFixed(0)}% of spending (${top.expenseDisplay}).`,
    );
  }

  if (projection?.projectedExpenseMinor != null && projection.projectedExpenseDisplay) {
    const previous = history[0];
    if (previous && previous.expenseMinor > 0n) {
      const diff = projection.projectedExpenseMinor - previous.expenseMinor;
      const more = diff > 0n;
      insights.push(
        `At this pace you'll spend ${projection.projectedExpenseDisplay} this month, ${formatMinor(
          more ? diff : -diff,
          spending.currency,
        )} ${more ? "more" : "less"} than ${shortMonth(previous.month)}.`,
      );
    } else {
      insights.push(
        `At this pace you'll spend ${projection.projectedExpenseDisplay} this month.`,
      );
    }
  }

  const prior = history.slice(0, 3);
  if (prior.length > 0) {
    let rising: { name: string; percent: number } | null = null;
    for (const category of spending.byCategory) {
      let sum = 0n;
      let months = 0;
      for (const row of prior) {
        const match = row.topCategories.find(
          (c) => c.categoryId === category.categoryId,
        );
        if (match) {
          sum += match.expenseMinor;
          months += 1;
        }
      }
      if (months === 0 || sum === 0n) continue;
      const average = sum / BigInt(months);
      if (average === 0n) continue;
      if (category.expenseMinor * 100n > average * 125n) {
        const percent = Number(
          ((category.expenseMinor - average) * 100n) / average,
        );
        if (!rising || percent > rising.percent) {
          rising = { name: category.categoryName, percent };
        }
      }
    }
    if (rising) {
      insights.push(
        `${rising.name} is ${rising.percent.toFixed(0)}% above your 3-month average.`,
      );
    }
  }

  return insights.slice(0, 4);
}