import { describe, expect, it } from "vitest";
import {
  selectMoneyGoal,
  selectMoneySavedMinor,
} from "../../src/features/goals/money";
import { selectHabitGoal } from "../../src/features/goals/habit";
import {
  parseCustomFields,
  parseMajorToMinor,
  sanitizeCustomFields,
  validateGoalForm,
  blankGoalForm,
  blankCustomField,
} from "../../src/features/goals/types";
import {
  selectGoalsDashboard,
  type AnalyticsEntry,
  type AnalyticsGoal,
} from "../../src/features/goals/analytics";

const MONEY_GOAL = {
  id: "bike",
  title: "New bike",
  currency: "PKR" as const,
  targetMinor: 12_000_000n,
  openingMinor: 0n,
  cadence: "monthly" as const,
  deadlineDate: "2026-12-31",
  startDate: "2026-01-01",
};

function entry(
  id: string,
  overrides: Partial<AnalyticsEntry> = {},
): AnalyticsEntry {
  return {
    id,
    goalId: "bike",
    kind: "contribution",
    amountMinor: 100_000n,
    quantity: null,
    occurredOn: "2026-01-10",
    note: null,
    version: 1,
    ...overrides,
  };
}

describe("money goal analytics", () => {
  const entries = [
    entry("jan", { occurredOn: "2026-01-10" }),
    entry("feb", { occurredOn: "2026-02-10", amountMinor: 200_000n }),
    entry("withdraw", {
      kind: "withdrawal",
      occurredOn: "2026-03-05",
      amountMinor: 50_000n,
    }),
    entry("may", { occurredOn: "2026-05-10", amountMinor: 50_000n }),
    entry("jun", { occurredOn: "2026-06-02", amountMinor: 50_000n }),
  ];

  it("adds opening, contributions, and withdrawals", () => {
    expect(selectMoneySavedMinor({ openingMinor: 10_000n }, entries)).toBe(
      360_000n,
    );
    const stats = selectMoneyGoal(MONEY_GOAL, entries, {
      localDate: "2026-06-06",
    });
    expect(stats.savedMinor).toBe(350_000n);
    expect(stats.remainingMinor).toBe(11_650_000n);
    expect(stats.percent).toBe(3);
    expect(stats.contributionCount).toBe(4);
    expect(stats.state).toBe("behind");
  });

  it("computes required rates, average, streak, and projection", () => {
    const stats = selectMoneyGoal(MONEY_GOAL, entries, {
      localDate: "2026-06-06",
    });
    expect(stats.daysLeft).toBe(208);
    expect(stats.requiredPerDayMinor).not.toBeNull();
    expect(stats.requiredPerWeekMinor).not.toBeNull();
    expect(stats.requiredPerMonthMinor).not.toBeNull();
    expect(stats.cadenceAmountMinor).toBe(stats.requiredPerMonthMinor);
    expect(stats.streakMonths).toBe(2);
    expect(stats.lastContributionOn).toBe("2026-06-02");
    expect(stats.daysSinceLastContribution).toBe(4);
    expect(stats.series).toHaveLength(12);
    expect(stats.series.at(-1)?.month).toBe("2026-06");
    expect(stats.averageMonthlyMinor).not.toBeNull();
    expect(stats.projectedMonth).toMatch(/^\d{4}-\d{2}$/);
  });

  it("marks a funded goal complete and treats an overdue goal as overdue", () => {
    const complete = selectMoneyGoal(
      { ...MONEY_GOAL, targetMinor: 300_000n },
      entries,
      { localDate: "2026-06-06" },
    );
    expect(complete.state).toBe("complete");
    expect(complete.remainingMinor).toBe(0n);
    expect(complete.percent).toBe(100);

    const overdue = selectMoneyGoal(
      { ...MONEY_GOAL, deadlineDate: "2026-05-01" },
      entries,
      { localDate: "2026-06-06" },
    );
    expect(overdue.state).toBe("overdue");
    expect(overdue.daysLeft).toBe(-36);
    expect(overdue.requiredPerMonthMinor).toBeNull();
  });

  it("omits required rates without a deadline", () => {
    const stats = selectMoneyGoal(
      { ...MONEY_GOAL, deadlineDate: null },
      entries,
      { localDate: "2026-06-06" },
    );
    expect(stats.requiredPerDayMinor).toBeNull();
    expect(stats.state).toBe("no_deadline");
    expect(stats.daysLeft).toBeNull();
  });
});

describe("habit analytics", () => {
  const daily = {
    id: "gym",
    cadence: "daily" as const,
    targetValue: 1,
    unit: null,
  };

  function checkIn(date: string, quantity: number | null = null): AnalyticsEntry {
    return entry(date, {
      goalId: "gym",
      kind: "check_in",
      amountMinor: null,
      quantity,
      occurredOn: date,
    });
  }

  it("counts a current daily streak through yesterday", () => {
    const stats = selectHabitGoal(
      daily,
      [checkIn("2026-12-01"), checkIn("2026-12-02"), checkIn("2026-12-03")],
      { localDate: "2026-12-04" },
    );
    expect(stats.currentStreak).toBe(3);
    expect(stats.bestStreak).toBe(3);
    expect(stats.thisPeriod).toBe(0);
    expect(stats.periodMet).toBe(false);
    expect(stats.series).toHaveLength(30);
  });

  it("marks a daily target met and records the best streak", () => {
    const stats = selectHabitGoal(
      daily,
      [
        checkIn("2026-11-01"),
        checkIn("2026-11-02"),
        checkIn("2026-12-02"),
        checkIn("2026-12-03"),
        checkIn("2026-12-04"),
      ],
      { localDate: "2026-12-04" },
    );
    expect(stats.currentStreak).toBe(3);
    expect(stats.bestStreak).toBe(3);
    expect(stats.thisPeriod).toBe(1);
    expect(stats.periodMet).toBe(true);
    expect(stats.thisMonth).toBe(3);
  });

  it("supports weekly targets and measured check-ins", () => {
    const weekly = {
      id: "run",
      cadence: "weekly" as const,
      targetValue: 3,
      unit: "km",
    };
    const stats = selectHabitGoal(
      weekly,
      [
        checkIn("2026-12-01", 5),
        checkIn("2026-12-02", 3),
        checkIn("2026-12-04", 7),
      ],
      { localDate: "2026-12-04" },
    );
    expect(stats.cadence).toBe("weekly");
    expect(stats.thisWeek).toBe(3);
    expect(stats.thisPeriod).toBe(3);
    expect(stats.periodMet).toBe(true);
    expect(stats.currentStreak).toBe(1);
    expect(stats.latestQuantity).toBe(7);
    expect(stats.totalQuantity).toBe(15);
  });
});

describe("custom goal fields", () => {
  it("parses untrusted arrays and drops blank labels", () => {
    const fields = parseCustomFields([
      { id: "a", label: "Route", type: "text", value: "Coastal" },
      { label: " ", type: "text", value: "x" },
      { label: "Done", type: "checkbox", value: true },
      "not an object",
    ]);
    expect(fields).toHaveLength(2);
    expect(fields[1]).toMatchObject({ label: "Done", type: "checkbox", value: "true" });
  });

  it("sanitizes labels and caps the field count", () => {
    const many = Array.from({ length: 25 }, (_, index) => ({
      ...blankCustomField(),
      label: `Field ${index}`,
    }));
    expect(sanitizeCustomFields(many)).toHaveLength(20);
    expect(sanitizeCustomFields([{ ...blankCustomField(), label: "  Route  " }])[0]?.label).toBe(
      "Route",
    );
  });

  it("parses major amounts and validates money goals", () => {
    expect(parseMajorToMinor("1,250.50")).toBe(125_050n);
    expect(parseMajorToMinor("12")).toBe(1_200n);
    expect(parseMajorToMinor("1.999")).toBeNull();
    expect(parseMajorToMinor("abc")).toBeNull();

    const money = { ...blankGoalForm("money"), title: "Bike" };
    expect(validateGoalForm(money)).toBe("Enter a target greater than zero.");
    money.targetMajor = "120000";
    expect(validateGoalForm(money)).toBeNull();
  });
});

describe("typed goals dashboard", () => {
  const goals: AnalyticsGoal[] = [
    {
      id: "bike",
      title: "Bike",
      notes: null,
      deadlineDate: "2026-12-31",
      archivedAt: null,
      position: "a",
      version: 1,
      goalType: "money",
      currency: "PKR",
      targetMinor: 100_000n,
      openingMinor: 0n,
      cadence: "monthly",
      startDate: "2026-01-01",
    },
    {
      id: "gym",
      title: "Gym",
      notes: null,
      deadlineDate: null,
      archivedAt: null,
      position: "b",
      version: 1,
      goalType: "habit",
      cadence: "daily",
      targetValue: 1,
    },
    {
      id: "ship",
      title: "Ship",
      notes: null,
      deadlineDate: null,
      archivedAt: null,
      position: "c",
      version: 1,
      goalType: "project",
    },
  ];
  const entries: AnalyticsEntry[] = [
    entry("bike-1", { goalId: "bike", amountMinor: 25_000n }),
    entry("gym-1", {
      goalId: "gym",
      kind: "check_in",
      amountMinor: null,
      occurredOn: "2026-12-06",
    }),
  ];

  const dashboard = selectGoalsDashboard({
    goals,
    items: [
      {
        id: "item-1",
        goalId: "ship",
        title: "Write",
        status: "done",
        position: "a",
        statusChangedAt: "2026-12-01T12:00:00Z",
        version: 1,
      },
    ],
    tasks: [],
    entries,
    asOf: { localDate: "2026-12-06", timezone: "Asia/Karachi" },
  });

  it("counts goals by type and totals money per currency", () => {
    expect(dashboard.totals.byType).toEqual({
      project: 1,
      money: 1,
      habit: 1,
      learning: 0,
      health: 0,
      custom: 0,
    });
    expect(dashboard.totals.moneySavedByCurrency.PKR).toBe(25_000n);
    expect(dashboard.totals.moneyTargetByCurrency.PKR).toBe(100_000n);
    expect(dashboard.totals.habitCheckInsThisWeek).toBe(1);
  });

  it("gives each row a type-specific headline and percent", () => {
    const bike = dashboard.rows.find((row) => row.goal.id === "bike");
    const gym = dashboard.rows.find((row) => row.goal.id === "gym");
    const ship = dashboard.rows.find((row) => row.goal.id === "ship");
    expect(bike?.type).toBe("money");
    expect(bike?.percent).toBe(25);
    expect(bike?.headline).toContain("PKR");
    expect(gym?.type).toBe("habit");
    expect(gym?.percent).toBe(100);
    expect(gym?.progressStatus).toBe("complete");
    expect(ship?.percent).toBe(100);
    expect(ship?.progressStatus).toBe("complete");
  });
});
