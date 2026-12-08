import { daysBetweenLocalDates, type OwnerClock } from "@/lib/clock";
import type { BoardDaySnapshotItem } from "@/features/board/board-day-api";

export type FinePeriod = "day" | "week" | "month" | "year" | "all";

export type FineRange = { from: string | null; to: string };

export type FineRates = { mandatoryMinor: bigint; otherMinor: bigint };

export type FineDayRecord = {
  localDate: string;
  snapshot: BoardDaySnapshotItem[];
};

export type SnapshotCounts = {
  mandatoryDone: number;
  mandatoryLeft: number;
  otherDone: number;
  otherLeft: number;
};

export type FineDay = SnapshotCounts & {
  localDate: string;
  fineMinor: bigint;
};

export type FineSummary = {
  range: FineRange;
  days: FineDay[];
  recordedDays: number;
  unrecordedDays: number | null;
  daysWithMissedMandatory: number;
  mandatoryLeft: number;
  otherLeft: number;
  fineMinor: bigint;
};

export function fineRange(
  period: FinePeriod,
  clock: Pick<OwnerClock, "localDate" | "weekStartDate" | "monthKey">,
): FineRange {
  const to = clock.localDate;
  switch (period) {
    case "day":
      return { from: to, to };
    case "week":
      return { from: clock.weekStartDate, to };
    case "month":
      return { from: `${clock.monthKey}-01`, to };
    case "year":
      return { from: `${clock.localDate.slice(0, 4)}-01-01`, to };
    default:
      return { from: null, to };
  }
}

export function summarizeSnapshot(
  items: Array<Pick<BoardDaySnapshotItem, "status" | "mandatory">>,
): SnapshotCounts {
  let mandatoryDone = 0;
  let mandatoryLeft = 0;
  let otherDone = 0;
  let otherLeft = 0;
  for (const item of items) {
    const done = item.status === "done";
    if (item.mandatory === true) {
      if (done) mandatoryDone += 1;
      else mandatoryLeft += 1;
    } else if (done) {
      otherDone += 1;
    } else {
      otherLeft += 1;
    }
  }
  return { mandatoryDone, mandatoryLeft, otherDone, otherLeft };
}

export function selectFineSummary(
  records: FineDayRecord[],
  range: FineRange,
  rates: FineRates,
): FineSummary {
  const days = records
    .filter(
      (record) =>
        record.localDate <= range.to &&
        (range.from == null || record.localDate >= range.from),
    )
    .map((record) => {
      const counts = summarizeSnapshot(record.snapshot);
      return {
        localDate: record.localDate,
        ...counts,
        fineMinor:
          BigInt(counts.mandatoryLeft) * rates.mandatoryMinor +
          BigInt(counts.otherLeft) * rates.otherMinor,
      };
    })
    .sort((a, b) => b.localDate.localeCompare(a.localDate));

  let mandatoryLeft = 0;
  let otherLeft = 0;
  let fineMinor = 0n;
  let daysWithMissedMandatory = 0;
  for (const day of days) {
    mandatoryLeft += day.mandatoryLeft;
    otherLeft += day.otherLeft;
    fineMinor += day.fineMinor;
    if (day.mandatoryLeft > 0) daysWithMissedMandatory += 1;
  }

  const unrecordedDays =
    range.from == null
      ? null
      : Math.max(
          0,
          daysBetweenLocalDates(range.from, range.to) + 1 - days.length,
        );

  return {
    range,
    days,
    recordedDays: days.length,
    unrecordedDays,
    daysWithMissedMandatory,
    mandatoryLeft,
    otherLeft,
    fineMinor,
  };
}
