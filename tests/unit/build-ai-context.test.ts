import { describe, expect, it } from "vitest";
import { assembleAiContext, type LoadedAiData } from "../../src/features/ai/buildAiContext";
import { ownerClock } from "../../src/lib/clock";
import type { ResolvedScope } from "../../src/features/ai/types";
import { helmetFund } from "../fixtures/helmet";

function emptyData(): LoadedAiData {
  return {
    timezone: "Asia/Karachi",
    reportingCurrency: "PKR",
    tasks: [],
    goals: [],
    goalItems: [],
    itemsByGoal: new Map(),
    tasksForGoals: [],
    categories: [],
    budgets: [],
    expenses: [],
    ledger: [],
    rates: [],
    funds: [helmetFund()],
    savingsEntries: [],
    availableGoalIds: new Set(),
  };
}

describe("assembleAiContext", () => {
  it("finance off leaves review money sections null", () => {
    const scope: ResolvedScope = {
      finance: false,
      goalIds: [],
      goalMode: "none",
      month: "2026-02",
      monthCount: 1,
      monthMode: "selected",
      taskSummary: false,
    };
    const clock = ownerClock({ timezone: "Asia/Karachi" }, new Date("2026-02-15T12:00:00Z"));
    const built = assembleAiContext(
      scope,
      emptyData(),
      clock,
      "2026-02-15T12:00:00.000Z",
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.document.review?.budgets).toBeNull();
    expect(built.document.review?.cashflow).toBeNull();
    expect(built.document.review?.savings).toBeNull();
    expect(built.jsonCompact).not.toMatch(/accountId/);
  });

  it("finance on carries category spending and earlier months without rows", () => {
    const data = emptyData();
    data.categories = [
      { id: "food", name: "Food", kind: "expense", archivedAt: null },
      { id: "salary", name: "Salary", kind: "income", archivedAt: null },
    ];
    const ledger = [
      {
        id: "e1",
        accountId: "acct-1",
        categoryId: "food",
        kind: "expense" as const,
        amountMinor: 25000n,
        currency: "PKR" as const,
        occurredOn: "2026-02-03",
        voidedAt: null,
        transferLeg: null,
        note: "secret note",
      },
      {
        id: "e2",
        accountId: "acct-1",
        categoryId: "food",
        kind: "expense" as const,
        amountMinor: 10000n,
        currency: "PKR" as const,
        occurredOn: "2026-01-10",
        voidedAt: null,
        transferLeg: null,
        note: null,
      },
      {
        id: "e3",
        accountId: "acct-1",
        categoryId: "salary",
        kind: "income" as const,
        amountMinor: 100000n,
        currency: "PKR" as const,
        occurredOn: "2026-02-01",
        voidedAt: null,
        transferLeg: null,
        note: null,
      },
    ];
    data.expenses = ledger;
    data.ledger = ledger;
    const scope: ResolvedScope = {
      finance: true,
      goalIds: [],
      goalMode: "none",
      month: "2026-02",
      monthCount: 3,
      monthMode: "selected",
      taskSummary: false,
    };
    const clock = ownerClock(
      { timezone: "Asia/Karachi" },
      new Date("2026-02-15T12:00:00Z"),
    );
    const built = assembleAiContext(
      scope,
      data,
      clock,
      "2026-02-15T12:00:00.000Z",
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    expect(built.document.review?.spending?.byCategory[0]).toMatchObject({
      categoryName: "Food",
      expenseMinor: "25000",
      sharePercent: 100,
    });
    expect(built.document.review?.history.map((row) => row.month)).toEqual([
      "2026-01",
      "2025-12",
    ]);
    expect(built.jsonCompact).not.toContain("acct-1");
    expect(built.jsonCompact).not.toContain("secret note");
    expect(built.jsonCompact).not.toContain("accountId");
  });

  it("finance on includes helmet savings formatting", () => {
    const scope: ResolvedScope = {
      finance: true,
      goalIds: [],
      goalMode: "none",
      month: "2026-02",
      monthCount: 1,
      monthMode: "selected",
      taskSummary: false,
    };
    const clock = ownerClock({ timezone: "Asia/Karachi" }, new Date("2026-02-15T12:00:00Z"));
    const built = assembleAiContext(
      scope,
      emptyData(),
      clock,
      "2026-02-15T12:00:00.000Z",
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const row = built.document.review?.savings?.[0];
    expect(row?.shortfallDisplay).toBe("PKR 10,000.00 behind");
    expect(row?.revisedMonthlyDisplay).toBe("PKR 10,909.09");
  });
});