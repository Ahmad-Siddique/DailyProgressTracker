import { describe, expect, it } from "vitest";
import {
  selectCategorySpending,
  selectDailyExpense,
  selectMoneyInsights,
  selectMonthProjection,
  selectMonthlyCashflow,
  selectMonthlyHistory,
  type CategoryRow,
  type LedgerEntryRow,
} from "../../src/features/money/selectors";

const categories: CategoryRow[] = [
  { id: "food", name: "Food", kind: "expense", archivedAt: null },
  { id: "salary", name: "Salary", kind: "income", archivedAt: null },
];

function entry(
  overrides: Partial<LedgerEntryRow> & Pick<LedgerEntryRow, "id" | "kind">,
): LedgerEntryRow {
  return {
    accountId: "acct",
    categoryId: overrides.kind === "income" ? "salary" : "food",
    amountMinor: 1000n,
    currency: "PKR",
    occurredOn: "2026-11-02",
    voidedAt: null,
    transferLeg: null,
    ...overrides,
  };
}

const rate = { pkrMinorPerUsd: 27850n };

describe("money month selectors", () => {
  it("groups converted expenses by category", () => {
    const spending = selectCategorySpending(
      [
        entry({ id: "1", kind: "expense", amountMinor: 10000n }),
        entry({
          id: "2",
          kind: "expense",
          amountMinor: 1000n,
          currency: "USD",
          occurredOn: "2026-11-03",
        }),
        entry({ id: "3", kind: "income", amountMinor: 50000n }),
        entry({
          id: "4",
          kind: "expense",
          amountMinor: 500n,
          voidedAt: "2026-11-04T00:00:00Z",
        }),
        entry({
          id: "5",
          kind: "expense",
          amountMinor: 999n,
          occurredOn: "2026-10-31",
        }),
      ],
      "2026-11",
      categories,
      rate,
      "PKR",
    );

    expect(spending.totalExpenseMinor).toBe(288500n);
    expect(spending.transactionCount).toBe(2);
    expect(spending.byCategory).toHaveLength(1);
    expect(spending.byCategory[0]?.categoryName).toBe("Food");
    expect(spending.byCategory[0]?.sharePercent).toBe(100);
  });

  it("marks converted totals partial when the rate is missing", () => {
    const spending = selectCategorySpending(
      [
        entry({ id: "1", kind: "expense", amountMinor: 10000n }),
        entry({
          id: "2",
          kind: "expense",
          amountMinor: 1000n,
          currency: "USD",
        }),
      ],
      "2026-11",
      categories,
      { missing: true },
      "PKR",
    );

    expect(spending.totalExpenseMinor).toBe(10000n);
    expect(spending.partial).toBe(true);
    expect(spending.excludedCurrencies).toEqual(["USD"]);
    expect(spending.byCategory[0]?.partial).toBe(true);
  });

  it("builds a daily series with one point per day", () => {
    const daily = selectDailyExpense(
      [
        entry({ id: "1", kind: "expense", amountMinor: 1000n }),
        entry({
          id: "2",
          kind: "expense",
          amountMinor: 2500n,
          occurredOn: "2026-11-02",
        }),
      ],
      "2026-11",
      rate,
      "PKR",
    );

    expect(daily.points).toHaveLength(30);
    expect(daily.points[1]?.expenseMinor).toBe(3500n);
    expect(daily.points[2]?.expenseMinor).toBe(0n);
  });

  it("projects month-end from the current pace", () => {
    const spending = selectCategorySpending(
      [entry({ id: "1", kind: "expense", amountMinor: 30000n })],
      "2026-11",
      categories,
      rate,
      "PKR",
    );
    const cashflow = selectMonthlyCashflow(
      [
        entry({ id: "2", kind: "income", amountMinor: 100000n }),
        entry({ id: "3", kind: "expense", amountMinor: 30000n }),
      ],
      "2026-11",
      "PKR",
      rate,
    );
    const projection = selectMonthProjection(
      spending,
      cashflow,
      "2026-11",
      "2026-11-10",
    );

    expect(projection.current).toBe(true);
    expect(projection.daysElapsed).toBe(10);
    expect(projection.projectedExpenseMinor).toBe(90000n);
    expect(projection.projectedNetMinor).toBe(10000n);
  });

  it("does not project a past month", () => {
    const spending = selectCategorySpending(
      [entry({ id: "1", kind: "expense", amountMinor: 30000n })],
      "2026-11",
      categories,
      rate,
      "PKR",
    );
    const cashflow = selectMonthlyCashflow([], "2026-11", "PKR", rate);
    const projection = selectMonthProjection(
      spending,
      cashflow,
      "2026-11",
      "2026-12-02",
    );

    expect(projection.current).toBe(false);
    expect(projection.projectedExpenseMinor).toBeNull();
  });

  it("builds compact monthly history", () => {
    const history = selectMonthlyHistory(
      [
        entry({ id: "1", kind: "expense", amountMinor: 10000n }),
        entry({ id: "2", kind: "income", amountMinor: 40000n }),
        entry({
          id: "3",
          kind: "expense",
          amountMinor: 5000n,
          occurredOn: "2026-10-04",
        }),
      ],
      "2026-11",
      2,
      categories,
      [],
      "PKR",
    ).months;

    expect(history.map((row) => row.month)).toEqual(["2026-11", "2026-10"]);
    expect(history[0]?.netMinor).toBe(30000n);
    expect(history[1]?.expenseMinor).toBe(5000n);
  });

  it("writes short insights for the top category and an over-budget row", () => {
    const spending = selectCategorySpending(
      [entry({ id: "1", kind: "expense", amountMinor: 50000n })],
      "2026-11",
      categories,
      rate,
      "PKR",
    );
    const insights = selectMoneyInsights({
      spending,
      budgets: [
        {
          categoryId: "food",
          categoryName: "Food",
          currency: "PKR",
          budgetMinor: 20000n,
          actualMinor: 50000n,
          remainingMinor: -30000n,
          overageMinor: 30000n,
          partial: false,
          excludedExpenseCount: 0,
        },
      ],
      history: [],
      projection: null,
    });

    expect(insights[0]).toContain("Food is PKR 300.00 over budget.");
    expect(insights.some((line) => line.includes("100% of spending"))).toBe(true);
  });
});
