import { describe, expect, it } from "vitest";
import {
  isAmountExpression,
  parseAmountExpression,
} from "@/features/money/amount-expression";
import { parseTagInput } from "@/features/money/tags";
import { dueDatesForRule } from "@/features/money/recurring";
import {
  selectBudgetAlerts,
  selectBudgetStatus,
  selectFrequentExpenses,
  selectSafeToSpend,
  selectTagTotals,
  type LedgerEntryRow,
} from "@/features/money/selectors";

function entry(overrides: Partial<LedgerEntryRow>): LedgerEntryRow {
  return {
    id: "e1",
    accountId: "a1",
    categoryId: "c1",
    kind: "expense",
    amountMinor: 1000n,
    currency: "PKR",
    occurredOn: "2026-12-05",
    voidedAt: null,
    transferLeg: null,
    note: null,
    tags: [],
    version: 1,
    ...overrides,
  };
}

describe("parseAmountExpression", () => {
  it("reads a product", () => {
    expect(parseAmountExpression("2*350")).toBe(70000n);
  });

  it("reads a sum with commas and spaces", () => {
    expect(parseAmountExpression("1,200 + 150")).toBe(135000n);
  });

  it("reads brackets", () => {
    expect(parseAmountExpression("(2+3)*4")).toBe(2000n);
  });

  it("rounds a division to paisa", () => {
    expect(parseAmountExpression("100/3")).toBe(3333n);
  });

  it("treats a plain number as an amount", () => {
    expect(parseAmountExpression("99.5")).toBe(9950n);
  });

  it("rejects words, broken sums and division by zero", () => {
    expect(parseAmountExpression("biryani")).toBeNull();
    expect(parseAmountExpression("5/")).toBeNull();
    expect(parseAmountExpression("5/0")).toBeNull();
    expect(parseAmountExpression("1.2.3")).toBeNull();
    expect(parseAmountExpression("")).toBeNull();
  });

  it("spots a real sum but not a plain number", () => {
    expect(isAmountExpression("2*350")).toBe(true);
    expect(isAmountExpression("350")).toBe(false);
    expect(isAmountExpression("2*")).toBe(false);
  });
});

describe("parseTagInput", () => {
  it("splits, trims and drops repeats", () => {
    expect(parseTagInput(" trip, Food , trip,")).toEqual(["trip", "Food"]);
  });

  it("keeps the list short", () => {
    const tags = parseTagInput("a,b,c,d,e,f,g,h,i,j");
    expect(tags).toHaveLength(8);
  });

  it("caps a long tag", () => {
    expect(parseTagInput("x".repeat(40))[0]?.length).toBe(24);
  });
});

describe("dueDatesForRule", () => {
  it("posts each month from the start date", () => {
    expect(
      dueDatesForRule({
        startOn: "2026-10-05",
        dayOfMonth: 5,
        today: "2026-12-09",
      }),
    ).toEqual(["2026-10-05", "2026-11-05", "2026-12-05"]);
  });

  it("skips months before the start", () => {
    expect(
      dueDatesForRule({
        startOn: "2026-12-20",
        dayOfMonth: 5,
        today: "2026-12-31",
      }),
    ).toEqual([]);
  });

  it("uses the last day in a short month", () => {
    expect(
      dueDatesForRule({
        startOn: "2026-01-31",
        dayOfMonth: 31,
        today: "2026-02-28",
      }),
    ).toEqual(["2026-01-31", "2026-02-28"]);
  });
});

describe("selectSafeToSpend", () => {
  const budgets = [
    {
      id: "b1",
      categoryId: "c1",
      categoryName: "Food",
      month: "2026-12",
      currency: "PKR" as const,
      amountMinor: 3000000n,
    },
  ];

  it("shares the remaining budget across the days left", () => {
    const result = selectSafeToSpend({
      entries: [entry({ amountMinor: 1200000n, occurredOn: "2026-12-03" })],
      budgets,
      month: "2026-12",
      today: "2026-12-09",
      rate: { missing: true },
      reportingCurrency: "PKR",
    });
    expect(result.hasBudget).toBe(true);
    expect(result.remainingMinor).toBe(1800000n);
    expect(result.daysLeft).toBe(23);
    expect(result.perDayMinor).toBe(78260n);
  });

  it("reports no budget when none exist", () => {
    const result = selectSafeToSpend({
      entries: [],
      budgets: [],
      month: "2026-12",
      today: "2026-12-09",
      rate: { missing: true },
      reportingCurrency: "PKR",
    });
    expect(result.hasBudget).toBe(false);
    expect(result.perDayMinor).toBe(0n);
  });
});

describe("selectBudgetAlerts", () => {
  const rate = { missing: true } as const;

  it("flags a budget at the warning line", () => {
    const status = selectBudgetStatus(
      {
        id: "b1",
        categoryId: "c1",
        categoryName: "Food",
        month: "2026-12",
        currency: "PKR",
        amountMinor: 100000n,
      },
      [entry({ amountMinor: 85000n })],
      rate,
    );
    const alerts = selectBudgetAlerts([status]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.percent).toBe(85);
    expect(alerts[0]?.level).toBe("near");
  });

  it("stays quiet below the line", () => {
    const status = selectBudgetStatus(
      {
        id: "b1",
        categoryId: "c1",
        categoryName: "Food",
        month: "2026-12",
        currency: "PKR",
        amountMinor: 100000n,
      },
      [entry({ amountMinor: 50000n })],
      rate,
    );
    expect(selectBudgetAlerts([status])).toEqual([]);
  });
});

describe("selectTagTotals", () => {
  it("sums expenses per tag for the month", () => {
    const totals = selectTagTotals(
      [
        entry({ amountMinor: 20000n, tags: ["trip", "food"] }),
        entry({ id: "e2", amountMinor: 5000n, tags: ["Food"], categoryId: "c2" }),
        entry({ id: "e3", amountMinor: 9000n, tags: ["trip"], occurredOn: "2026-11-30" }),
      ],
      "2026-12",
      { missing: true },
      "PKR",
    );
    expect(totals).toHaveLength(2);
    expect(totals[0]?.tag).toBe("food");
    expect(totals[0]?.expenseMinor).toBe(25000n);
    expect(totals[0]?.count).toBe(2);
    expect(totals[1]?.tag).toBe("trip");
    expect(totals[1]?.expenseMinor).toBe(20000n);
    expect(totals[1]?.count).toBe(1);
  });
});

describe("selectFrequentExpenses", () => {
  it("ranks repeated descriptions", () => {
    const list = selectFrequentExpenses(
      [
        entry({ amountMinor: 5000n, note: "Chai" }),
        entry({ id: "e2", amountMinor: 5000n, note: "chai" }),
        entry({ id: "e3", amountMinor: 30000n, note: "Fuel" }),
        entry({ id: "e4", amountMinor: 7000n, note: null }),
      ],
      "2026-12-09",
    );
    expect(list[0]?.description).toBe("Chai");
    expect(list[0]?.count).toBe(2);
    expect(list[1]?.description).toBe("Fuel");
    expect(list).toHaveLength(2);
  });

  it("ignores old and voided rows", () => {
    const list = selectFrequentExpenses(
      [
        entry({ note: "Chai", occurredOn: "2026-01-01" }),
        entry({ id: "e2", note: "Tea", voidedAt: "2026-12-01" }),
      ],
      "2026-12-09",
    );
    expect(list).toEqual([]);
  });
});
