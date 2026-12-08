import { describe, expect, it } from "vitest";
import type { BoardDaySnapshotItem } from "../../src/features/board/board-day-api";
import {
  fineRange,
  selectFineSummary,
  summarizeSnapshot,
  type FineDayRecord,
} from "../../src/features/board/fines";

function item(
  overrides: Partial<BoardDaySnapshotItem> & Pick<BoardDaySnapshotItem, "status">,
): BoardDaySnapshotItem {
  return {
    taskId: overrides.taskId ?? crypto.randomUUID(),
    title: overrides.title ?? "Task",
    status: overrides.status,
    notes: null,
    mandatory: overrides.mandatory ?? false,
    localDate: overrides.localDate ?? null,
    completedAt: null,
  };
}

function record(
  localDate: string,
  items: BoardDaySnapshotItem[],
): FineDayRecord {
  return { localDate, snapshot: items };
}

describe("summarizeSnapshot", () => {
  it("separates mandatory from other tasks and counts what is left", () => {
    const counts = summarizeSnapshot([
      item({ status: "done", mandatory: true }),
      item({ status: "todo", mandatory: true }),
      item({ status: "done" }),
      item({ status: "in_progress" }),
      item({ status: "backlog" }),
    ]);
    expect(counts).toEqual({
      mandatoryDone: 1,
      mandatoryLeft: 1,
      otherDone: 1,
      otherLeft: 2,
    });
  });

  it("treats a snapshot written before the flag existed as non-mandatory", () => {
    const legacy = item({ status: "todo" });
    delete (legacy as { mandatory?: boolean }).mandatory;
    expect(summarizeSnapshot([legacy])).toEqual({
      mandatoryDone: 0,
      mandatoryLeft: 0,
      otherDone: 0,
      otherLeft: 1,
    });
  });
});

describe("selectFineSummary", () => {
  const records = [
    record("2026-01-05", [
      item({ status: "todo", mandatory: true }),
      item({ status: "done", mandatory: true }),
      item({ status: "todo" }),
    ]),
    record("2026-01-06", [
      item({ status: "done", mandatory: true }),
      item({ status: "todo" }),
      item({ status: "todo" }),
    ]),
    record("2025-12-31", [item({ status: "todo", mandatory: true })]),
  ];

  it("charges each missed task and sums only the selected range", () => {
    const summary = selectFineSummary(
      records,
      { from: "2026-01-05", to: "2026-01-06" },
      { mandatoryMinor: 1000n, otherMinor: 250n },
    );
    expect(summary.recordedDays).toBe(2);
    expect(summary.mandatoryLeft).toBe(1);
    expect(summary.otherLeft).toBe(3);
    expect(summary.fineMinor).toBe(1750n);
    expect(summary.daysWithMissedMandatory).toBe(1);
    expect(summary.days.map((day) => day.localDate)).toEqual([
      "2026-01-06",
      "2026-01-05",
    ]);
    expect(summary.unrecordedDays).toBe(0);
  });

  it("leaves all-time unrecorded days unknown and excludes future records", () => {
    const summary = selectFineSummary(
      [...records, record("2030-01-01", [item({ status: "todo", mandatory: true })])],
      { from: null, to: "2026-01-06" },
      { mandatoryMinor: 100n, otherMinor: 100n },
    );
    expect(summary.recordedDays).toBe(3);
    expect(summary.mandatoryLeft).toBe(2);
    expect(summary.unrecordedDays).toBeNull();
  });

  it("counts days in the range that have no record", () => {
    const summary = selectFineSummary(
      records,
      { from: "2026-01-05", to: "2026-01-08" },
      { mandatoryMinor: 0n, otherMinor: 0n },
    );
    expect(summary.unrecordedDays).toBe(2);
  });
});

describe("fineRange", () => {
  const clock = {
    localDate: "2026-12-08",
    weekStartDate: "2026-12-07",
    monthKey: "2026-12",
  };

  it("uses Monday weeks, calendar months, calendar years and all time", () => {
    expect(fineRange("day", clock)).toEqual({
      from: "2026-12-08",
      to: "2026-12-08",
    });
    expect(fineRange("week", clock)).toEqual({
      from: "2026-12-07",
      to: "2026-12-08",
    });
    expect(fineRange("month", clock)).toEqual({
      from: "2026-12-01",
      to: "2026-12-08",
    });
    expect(fineRange("year", clock)).toEqual({
      from: "2026-01-01",
      to: "2026-12-08",
    });
    expect(fineRange("all", clock)).toEqual({ from: null, to: "2026-12-08" });
  });
});
