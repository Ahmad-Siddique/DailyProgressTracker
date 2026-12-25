import { describe, expect, it } from "vitest";
import {
  selectTargetSummaries,
  type LedgerEntryRow,
} from "../../src/features/money/selectors";
import type { MoneyTarget } from "../../src/features/money/types";

function target(overrides: Partial<MoneyTarget> = {}): MoneyTarget {
  return {
    id: "t1",
    name: "Monthly Allowance",
    kind: "allowance",
    currency: "PKR",
    archivedAt: null,
    version: 1,
    ...overrides,
  };
}

function entry(
  overrides: Partial<LedgerEntryRow> & Pick<LedgerEntryRow, "id" | "kind">,
): LedgerEntryRow {
  return {
    accountId: "a1",
    categoryId: "c1",
    amountMinor: 1000n,
    currency: "PKR",
    occurredOn: "2026-12-10",
    voidedAt: null,
    transferLeg: null,
    targetId: "t1",
    ...overrides,
  };
}

describe("selectTargetSummaries", () => {
  it("adds deposits, subtracts payments and keeps month totals apart", () => {
    const summaries = selectTargetSummaries(
      [
        entry({ id: "d1", kind: "income", amountMinor: 2_000_000n }),
        entry({ id: "e1", kind: "expense", amountMinor: 35_000n }),
        entry({
          id: "e2",
          kind: "expense",
          amountMinor: 10_000n,
          voidedAt: "2026-12-11T00:00:00Z",
        }),
        entry({ id: "e3", kind: "expense", amountMinor: 5_000n, targetId: null }),
        entry({
          id: "old",
          kind: "expense",
          amountMinor: 12_000n,
          occurredOn: "2026-11-20",
        }),
        entry({ id: "usd", kind: "income", amountMinor: 500n, currency: "USD" }),
      ],
      [target()],
      "2026-12",
    );

    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      targetId: "t1",
      name: "Monthly Allowance",
      kind: "allowance",
      currency: "PKR",
      depositedMinor: 2_000_000n,
      spentMinor: 47_000n,
      balanceMinor: 1_953_000n,
      monthDepositedMinor: 2_000_000n,
      monthSpentMinor: 35_000n,
      depositedDisplay: "PKR 20,000.00",
      spentDisplay: "PKR 470.00",
      balanceDisplay: "PKR 19,530.00",
      monthSpentDisplay: "PKR 350.00",
      transactionCount: 3,
      lastActivityOn: "2026-12-10",
    });
  });

  it("handles an overspent target and skips archived targets", () => {
    const summaries = selectTargetSummaries(
      [
        entry({ id: "d1", kind: "income", amountMinor: 100_000n }),
        entry({ id: "e1", kind: "expense", amountMinor: 130_000n }),
        entry({
          id: "e2",
          kind: "expense",
          amountMinor: 9_000n,
          targetId: "archived",
        }),
      ],
      [target(), target({ id: "archived", name: "Old pot", archivedAt: "2026-01-01" })],
      "2026-12",
    );
    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.balanceMinor).toBe(-30_000n);
    expect(summaries[0]?.balanceDisplay).toBe("-PKR 300.00");
  });

  it("ignores transfers, even if they carry a target", () => {
    const summaries = selectTargetSummaries(
      [
        entry({
          id: "tr",
          kind: "transfer",
          amountMinor: 50_000n,
          transferLeg: "out",
        }),
      ],
      [target()],
    );
    expect(summaries[0]).toMatchObject({
      depositedMinor: 0n,
      spentMinor: 0n,
      transactionCount: 0,
      lastActivityOn: null,
    });
  });
});
